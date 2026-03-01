import { MapData, TileType } from '../types';
import { SeededRNG } from '../../utils/rng';

export interface GeneratorParams {
  width: number;
  height: number;
  tileSize: number;
  minLandCurrent: number; // 0.20
  maxLandCurrent: number; // 0.55
}

export class IslandGenerator {
  private rng!: SeededRNG;
  private tiles: TileType[] = [];
  private owners: number[] = []; 
  private islandIds: number[] = []; // Track unique ID of each island cluster
  private params: GeneratorParams;

  constructor(params: GeneratorParams) {
    this.params = params;
  }

  public generate(seed: string): MapData {
    let attempt = 0;
    let validMap: MapData | null = null;
    
    // We try to generate a valid map up to 10 times.
    // We modify the seed slightly for each internal attempt to ensure determinism 
    // from the initial seed (e.g. "seed", "seed-1", "seed-2").
    // This way, "mySeed" always produces the same result eventually.
    
    while (!validMap && attempt < 20) {
      const currentSeed = attempt === 0 ? seed : `${seed}-${attempt}`;
      this.rng = new SeededRNG(currentSeed);
      
      const map = this.generateSinglePass(currentSeed);
      
      const totalTiles = this.params.width * this.params.height;
      const coverage = map.landCount / totalTiles;
      
      if (coverage >= this.params.minLandCurrent && coverage <= this.params.maxLandCurrent) {
        validMap = map;
      }
      
      attempt++;
    }

    if (!validMap) {
      console.warn("Could not generate valid map within attempts, returning last attempt");
      return this.generateSinglePass(seed); // Fallback to raw seed
    }

    return validMap;
  }

  private generateSinglePass(seed: string): MapData {
    const { width, height } = this.params;
    this.tiles = bitFill(width * height, TileType.WATER);
    this.owners = bitFill(width * height, 0);
    this.islandIds = bitFill(width * height, 0);

    const margin = 10; 
    const gap = 10; // Reduced gap to blur the line
    const halfW = Math.floor(width / 2);
    
    // Left Zone: [margin, halfW + overlap]
    // We allow them to overlap slightly into the center to nudge each other
    const overlap = 15;

    const leftRect = {
        x: margin,
        y: margin,
        w: halfW - margin + overlap, 
        h: height - (margin * 2) 
    };

    const rightRect = {
        x: halfW - overlap,
        y: margin,
        w: halfW - margin + overlap,
        h: height - (margin * 2)
    };

    this.generateSide(leftRect, 5, 1);
    this.generateSide(rightRect, 5, 2);
    
    // Add 1-2 "Bridge" islands in the absolute center to break the seam
    const centerRect = {
        x: halfW - 40,
        y: margin + 20,
        w: 80,
        h: height - (margin * 2) - 40
    };
    this.generateSide(centerRect, 1, 3);

    // 3. Force Separation (Carve rivers)
    // We check for any adjacent land tiles that belong to different islands 
    // and turn them into water to ensure separation.
    this.carveRivers();

    // 4. Smoothing (Cellular Automata)
    this.applySmoothing(2); 
    
    // 5. Force Borders to Water (Safety net)
    this.clearBorders(2);

    // Count
    let landCount = 0;
    this.tiles.forEach(t => { if (t === TileType.LAND) landCount++; });

    return {
      width,
      height,
      tiles: [...this.tiles],
      owners: [...this.owners],
      seed,
      landCount,
      waterCount: (width * height) - landCount
    };
  }

  private generateSide(rect: {x: number, y: number, w: number, h: number}, minIslands: number, owner: number) {
      let islands = 0;
      let totalAttempts = 0;

      // We loop until we satisfy the minimum island count, or hit a safety break of too many total failures
      while (islands < minIslands && totalAttempts < 200) {
        // Try to add an island
        // Pick a random spot in the rect, but keep away from edges
        const buffer = 15;
        const cx = this.rng.range(rect.x + buffer, rect.x + rect.w - buffer);
        const cy = this.rng.range(rect.y + buffer, rect.y + rect.h - buffer);

        // Check if too close to existing land? 
        // We use a safe distance to prevent merging.
        if (this.hasLandNearby(cx, cy, 25)) {
            totalAttempts++;
            continue;
        }

        // Generate island
        // Use a unique ID for each attempt. We offset by owner to distinguish sides visually later? No, unique is enough.
        // We'll generate an ID like 1000 + islands + (owner * 100) or similar
        const uniqueId = (owner * 100) + islands + 1;
        this.generateIslandCluster(cx, cy, owner, uniqueId, rect);
        
        islands++;
      }
  }

  private generateIslandCluster(originX: number, originY: number, owner: number, islandId: number, bounds?: {x: number, y: number, w: number, h: number}) {
      // Bigger islands: ~20-30 tiles wide
      const points: Point[] = [{x: originX, y: originY}];
      const steps = this.rng.range(5, 12); // More steps for larger erratic shape
      let currX = originX;
      let currY = originY;

      for(let i=0; i<steps; i++) {
          const angle = this.rng.next() * Math.PI * 2;
          const dist = this.rng.range(6, 12); // Longer strides
          
          let nextX = currX + Math.cos(angle) * dist;
          let nextY = currY + Math.sin(angle) * dist;

          // Clamp to bounds if provided
          if (bounds) {
             const buf = 12; // Keep skeleton well inside so radius doesn't hit edge
             nextX = Math.max(bounds.x + buf, Math.min(bounds.x + bounds.w - buf, nextX));
             nextY = Math.max(bounds.y + buf, Math.min(bounds.y + bounds.h - buf, nextY));
          }

          currX = nextX;
          currY = nextY;
          points.push({x: currX, y: currY});
      }

      // Thicker strokes: radius 5.0 - 9.0 (Diameter 10-18)
      this.stampPath(points, 5.0, 9.0, owner, islandId, bounds);
  }

  private generateControlPoints(x1: number, y1: number, x2: number, y2: number, numIntermediates: number): Point[] {
    const points: Point[] = [];
    points.push({ x: x1, y: y1 });

    for (let i = 1; i <= numIntermediates; i++) {
        const t = i / (numIntermediates + 1);
        const lerpX = x1 + (x2 - x1) * t;
        const lerpY = y1 + (y2 - y1) * t;
        
        // Add random jitter
        const jitterX = this.rng.range(-5, 5);
        const jitterY = this.rng.range(-10, 10);
        
        points.push({ x: lerpX + jitterX, y: lerpY + jitterY });
    }

    points.push({ x: x2, y: y2 });
    return points;
  }

  private stampPath(points: Point[], minRadius: number, maxRadius: number, owner: number, islandId: number, bounds?: {x: number, y: number, w: number, h: number}) {
    // Walk through points and interpolate circles
    for (let i = 0; i < points.length - 1; i++) {
        const p1 = points[i];
        const p2 = points[i+1];
        
        const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
        const steps = Math.ceil(dist); // step every 1 unit roughly
        
        for (let s = 0; s <= steps; s++) {
            const t = s / steps;
            const cx = p1.x + (p2.x - p1.x) * t;
            const cy = p1.y + (p2.y - p1.y) * t;
            
            const r = minRadius + this.rng.next() * (maxRadius - minRadius);
            this.fillCircle(cx, cy, r, owner, islandId, bounds);
        }
    }
  }

  private fillCircle(cx: number, cy: number, r: number, owner: number, islandId: number, bounds?: {x: number, y: number, w: number, h: number}) {
      const startX = Math.floor(cx - r);
      const endX = Math.ceil(cx + r);
      const startY = Math.floor(cy - r);
      const endY = Math.ceil(cy + r);
      const r2 = r * r;

      for (let y = startY; y <= endY; y++) {
          for (let x = startX; x <= endX; x++) {
              // Basic boundary check
              if (x < 0 || x >= this.params.width || y < 0 || y >= this.params.height) continue;
              
              const dx = x - cx;
              const dy = y - cy;
              if (dx*dx + dy*dy <= r2) {
                  const idx = y * this.params.width + x;
                  // If land exists here, check if it's from another island
                  if (this.tiles[idx] === TileType.LAND) {
                      if (this.islandIds[idx] !== 0 && this.islandIds[idx] !== islandId) {
                          // Collision! We don't overwrite with our ID, preventing merging.
                          // Actually, we want a river. We can mark it as water?
                          // But later smoothing might fill it back in. 
                          // Let's just NOT add land here, and rely on a post-process 'carve' step
                          // to clean up boundaries.
                          continue;
                      }
                  }

                  this.tiles[idx] = TileType.LAND;
                  this.owners[idx] = owner;
                  this.islandIds[idx] = islandId;
              }
          }
      }
  }

  // Iterates through the map and turns LAND into WATER wherever two different islands touch
  private carveRivers() {
      const { width, height } = this.params;
      const removals: number[] = [];

      for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
              const idx = y * width + x;
              if (this.tiles[idx] !== TileType.LAND) continue;

              const currentId = this.islandIds[idx];
              if (currentId === 0) continue;

              // Check 8-way neighbors for contact with a different island ID
              // If we find one, this pixel is a "border" pixel and should be removed.
              let touchesDifferentIsland = false;
              for (let dy = -1; dy <= 1; dy++) {
                  for (let dx = -1; dx <= 1; dx++) {
                      if (dx === 0 && dy === 0) continue;
                      const nx = x + dx;
                      const ny = y + dy;
                      if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
                          const nIdx = ny * width + nx;
                          const nId = this.islandIds[nIdx];
                          // If neighbor has an ID (is land) and it's different -> border collision!
                          if (nId !== 0 && nId !== currentId) {
                              touchesDifferentIsland = true;
                              break;
                          }
                      }
                  }
                  if (touchesDifferentIsland) break;
              }

              if (touchesDifferentIsland) {
                  removals.push(idx);
              }
          }
      }

      // Apply removals to create the river
      // This is a 1-pixel gap. Cellular automata later might widen it or smooth it.
      for (const idx of removals) {
          this.tiles[idx] = TileType.WATER;
          this.islandIds[idx] = 0; 
          this.owners[idx] = 0; 
      }
  }

  private applySmoothing(iterations: number) {
    for (let i = 0; i < iterations; i++) {
        const newTiles = [...this.tiles];
        for (let y = 0; y < this.params.height; y++) {
            for (let x = 0; x < this.params.width; x++) {
                const neighbors = this.countLandNeighbors(x, y);
                const idx = y * this.params.width + x;
                const self = this.tiles[idx];

                if (self === TileType.WATER && neighbors >= 5) {
                    newTiles[idx] = TileType.LAND;
                } else if (self === TileType.LAND && neighbors < 3) { // Relaxed death rule to keep small islands
                    newTiles[idx] = TileType.WATER;
                }
            }
        }
        this.tiles = newTiles;
    }
  }

  private countLandNeighbors(x: number, y: number): number {
      let count = 0;
      for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
              if (dx === 0 && dy === 0) continue;
              const nx = x + dx;
              const ny = y + dy;
              // Treat out of bounds as Water (0)
              if (nx >= 0 && nx < this.params.width && ny >= 0 && ny < this.params.height) {
                  if (this.tiles[ny * this.params.width + nx] === TileType.LAND) {
                      count++;
                  }
              }
          }
      }
      return count;
  }

  private hasLandNearby(x: number, y: number, radius: number): boolean {
    const startX = Math.max(0, x - radius);
    const endX = Math.min(this.params.width - 1, x + radius);
    const startY = Math.max(0, y - radius);
    const endY = Math.min(this.params.height - 1, y + radius);

    for (let cy = startY; cy <= endY; cy++) {
        for (let cx = startX; cx <= endX; cx++) {
            if (this.tiles[cy * this.params.width + cx] === TileType.LAND) {
                return true;
            }
        }
    }
    return false;
  }

  private clearBorders(margin: number) {
      const { width, height } = this.params;
      for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
              if (x < margin || x >= width - margin || y < margin || y >= height - margin) {
                  this.tiles[y * width + x] = TileType.WATER;
              }
          }
      }
  }
}

interface Point { x: number; y: number; }

function bitFill<T>(length: number, val: T): T[] {
    return Array(length).fill(val);
}
