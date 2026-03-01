import * as Phaser from 'phaser';
import { MapData, TileType } from '../types';

export class MapRenderer {
  private scene: Phaser.Scene;
  private tileGraphics: Phaser.GameObjects.Graphics;
  private gridGraphics: Phaser.GameObjects.Graphics;
  // Labels are plain scene objects with scrollFactor 0 — no container
  private topLabels:    Phaser.GameObjects.Text[] = [];
  private bottomLabels: Phaser.GameObjects.Text[] = [];
  private leftLabels:   Phaser.GameObjects.Text[] = [];
  private rightLabels:  Phaser.GameObjects.Text[] = [];
  private config: { tileSize: number };

  private mapWidth: number = 0;
  private mapHeight: number = 0;
  private currentLODState: number = -1;
  private debugMode: boolean = false;
  private gridVisible: boolean = true;
  private currentLabelStep: number = 10;
  private currentLabelAngle: number = 0;
  private currentLabelFontSize: string = '14px';

  private colors = {
    [TileType.WATER]: 0x1d4f75, // Deep Blue
    [TileType.LAND]: 0x4a7c36,  // Island Green
    GRID: 0xffffff,
    TEXT: 0xffffff
  };

  private ownerColors: Record<number, number> = {
      1: 0xff5555, // Left (Red)
      2: 0x5555ff, // Right (Blue)
      3: 0xffff55  // Center (Yellow)
  };

  constructor(scene: Phaser.Scene, tileSize: number) {
    this.scene = scene;
    this.config = { tileSize };
    this.tileGraphics = this.scene.add.graphics();
    this.gridGraphics = this.scene.add.graphics();
  }

  public draw(map: MapData) {
    this.mapWidth = map.width;
    this.mapHeight = map.height;
    
    this.tileGraphics.clear();
    // We don't clear grid/labels here, updateGrid will handle it initially if we call it, 
    // but let's just do the tile rendering here.

    const { width, height, tiles } = map;
    const { tileSize } = this.config;

    // Draw Tiles
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        const type = tiles[idx];
        let color = this.colors[type];
        
        if (this.debugMode && type === TileType.LAND && map.owners && map.owners[idx]) {
            const owner = map.owners[idx];
            if (this.ownerColors[owner]) {
                color = this.ownerColors[owner];
            }
        }
        
        this.tileGraphics.fillStyle(color, 1);
        this.tileGraphics.fillRect(x * tileSize, y * tileSize, tileSize, tileSize);
      }
    }
    
    // Force grid update on next frame or immediately
    this.currentLODState = -1; 
  }

  public setDebug(enabled: boolean) {
      this.debugMode = enabled;
  }

  public updateGrid(zoom: number) {
    let newLODState = zoom > 1.2 ? 2 : zoom > 0.6 ? 1 : 0;

    const MAJOR_STEP = 10;
    const LABEL_CLOSE_STEP = 5;
    const showMinorGrid   = newLODState >= 2;  // minor lines only when fully zoomed in
    const showMinorLabels = newLODState >= 2;
    const { tileSize } = this.config;
    const width = this.mapWidth;
    const height = this.mapHeight;

    // 3. Label style config by LOD
    if (newLODState === 0) {
      this.currentLabelFontSize = '36px';
      this.currentLabelAngle = 0;
    } else if (newLODState === 1) {
      this.currentLabelFontSize = '28px';
      this.currentLabelAngle = 0;
    } else {
      this.currentLabelFontSize = '24px';
      this.currentLabelAngle = -60;
    }
    this.currentLabelStep = showMinorLabels ? LABEL_CLOSE_STEP : MAJOR_STEP;

    // Only redraw world grid when the LOD state changes.
    if (this.currentLODState !== newLODState) {
      this.currentLODState = newLODState;
      this.gridGraphics.clear();

      // 1. Draw Minor Grid Lines (Thin)
      if (showMinorGrid) {
        this.gridGraphics.lineStyle(1, this.colors.GRID, 0.1);
        // Vertical
        for (let x = 0; x <= width; x++) {
          if (x % MAJOR_STEP === 0) continue; // Skip major lines (drawn later)
          this.gridGraphics.moveTo(x * tileSize, 0);
          this.gridGraphics.lineTo(x * tileSize, height * tileSize);
        }
        // Horizontal
        for (let y = 0; y <= height; y++) {
          if (y % MAJOR_STEP === 0) continue;
          this.gridGraphics.moveTo(0, y * tileSize);
          this.gridGraphics.lineTo(width * tileSize, y * tileSize);
        }
      }

      // 2. Draw Major Grid Lines (Thick)
      this.gridGraphics.lineStyle(2, this.colors.GRID, 0.3);
      for (let x = 0; x <= width; x += MAJOR_STEP) {
        this.gridGraphics.moveTo(x * tileSize, 0);
        this.gridGraphics.lineTo(x * tileSize, height * tileSize);
      }
      for (let y = 0; y <= height; y += MAJOR_STEP) {
        this.gridGraphics.moveTo(0, y * tileSize);
        this.gridGraphics.lineTo(width * tileSize, y * tileSize);
      }
      this.gridGraphics.strokePath();

      // Rebuild label pool for new LOD
      this.destroyLabelPool();
      this.buildLabelPool(zoom);
    }

    // Update label positions every frame
    this.positionLabels(zoom);
  }

  // ─── Label pool lifecycle ─────────────────────────────────────────────────

  private buildLabelPool(zoom: number) {
    const camera = this.scene.cameras.main;
    const { tileSize } = this.config;
    const step = this.currentLabelStep;
    const ts = { fontSize: this.currentLabelFontSize, color: '#ffffff', fontFamily: 'monospace' };

    // Pre-allocate based on current view
    const maxCols = Math.ceil((camera.width / zoom)  / (tileSize * step)) + 4;
    const maxRows = Math.ceil((camera.height / zoom) / (tileSize * step)) + 4;

    for (let i = 0; i < maxCols; i++) {
      this.topLabels.push(this.scene.add.text(0, 0, '', ts).setDepth(100).setVisible(this.gridVisible));
      this.bottomLabels.push(this.scene.add.text(0, 0, '', ts).setDepth(100).setVisible(this.gridVisible));
    }
    for (let i = 0; i < maxRows; i++) {
      this.leftLabels.push(this.scene.add.text(0, 0, '', ts).setDepth(100).setOrigin(0.5).setVisible(this.gridVisible));
      this.rightLabels.push(this.scene.add.text(0, 0, '', ts).setDepth(100).setOrigin(0.5).setVisible(this.gridVisible));
    }
  }

  private destroyLabelPool() {
    [...this.topLabels, ...this.bottomLabels, ...this.leftLabels, ...this.rightLabels]
      .forEach(t => t.destroy());
    this.topLabels    = [];
    this.bottomLabels = [];
    this.leftLabels   = [];
    this.rightLabels  = [];
  }

  // ─── Per-frame sticky positioning ────────────────────────────────────────

  private positionLabels(zoom: number) {
    if (!this.gridVisible) return;

    const camera       = this.scene.cameras.main;
    const { tileSize } = this.config;
    const step         = this.currentLabelStep;

    const mapPxW = this.mapWidth  * tileSize;
    const mapPxH = this.mapHeight * tileSize;

    // Use absolute world view coordinates
    const vL = camera.worldView.x;
    const vR = camera.worldView.right;
    const vT = camera.worldView.y;
    const vB = camera.worldView.bottom;

    // Constrain the reading bounds to the map area
    const cL = Phaser.Math.Clamp(vL, 0, mapPxW);
    const cR = Phaser.Math.Clamp(vR, 0, mapPxW);
    const cT = Phaser.Math.Clamp(vT, 0, mapPxH);
    const cB = Phaser.Math.Clamp(vB, 0, mapPxH);

    const colStart = Math.floor(cL / tileSize);
    const colEnd   = Math.floor(cR / tileSize);
    const rowStart = Math.floor(cT / tileSize);
    const rowEnd   = Math.floor(cB / tileSize);

    const firstCol = Math.floor(colStart / step) * step;
    const firstRow = Math.floor(rowStart / step) * step;

    // Scale down the text so it combats Phaser's camera zoom and stays the requested pixel size
    const textScale = 1 / zoom;
    const padding = 24 / zoom;

    // To push labels outside the grid when zoomed out, we allow them to go into negative/surpassing world space 
    // when calculating map bounds clamps.
    const topY    = Math.max(vT + padding, -padding * 1.0);
    const bottomY = Math.min(vB - padding, mapPxH + (padding * 1.0));
    const leftX   = Math.max(vL + padding, -padding * 1.0);
    const rightX  = Math.min(vR - padding, mapPxW + (padding * 1.0));

    const ts = { fontSize: this.currentLabelFontSize, color: '#ffffff', fontFamily: 'monospace' };

    // ── Columns ────────────────────────────────────────────────
    let ci = 0;
    for (let col = firstCol; col <= colEnd; col += step) {
      if (ci >= this.topLabels.length) {
        this.topLabels.push(this.scene.add.text(0, 0, '', ts).setDepth(100).setVisible(this.gridVisible));
        this.bottomLabels.push(this.scene.add.text(0, 0, '', ts).setDepth(100).setVisible(this.gridVisible));
      }

      const wx  = col * tileSize;
      const lbl = String(col);
      const ang = this.currentLabelAngle;

      this.topLabels[ci]
        .setText(lbl).setFontSize(this.currentLabelFontSize)
        // Flip origin so the top text diagonals point downwards into screen!
        .setOrigin(ang !== 0 ? 1 : 0.5, 0.5).setAngle(ang).setScale(textScale)
        .setPosition(wx, topY).setVisible(true);

      this.bottomLabels[ci]
        .setText(lbl).setFontSize(this.currentLabelFontSize)
         // Flip origin so the bottom text diagonals point upwards into screen!
        .setOrigin(ang !== 0 ? 0 : 0.5, 0.5).setAngle(ang).setScale(textScale)
        .setPosition(wx, bottomY).setVisible(true);

      ci++;
    }
    for (let i = ci; i < this.topLabels.length; i++) {
      this.topLabels[i].setVisible(false);
      this.bottomLabels[i].setVisible(false);
    }

    // ── Rows ───────────────────────────────────────────────────
    let ri = 0;
    for (let row = firstRow; row <= rowEnd; row += step) {
      if (ri >= this.leftLabels.length) {
        this.leftLabels.push(this.scene.add.text(0, 0, '', ts).setDepth(100).setOrigin(0.5).setVisible(this.gridVisible));
        this.rightLabels.push(this.scene.add.text(0, 0, '', ts).setDepth(100).setOrigin(0.5).setVisible(this.gridVisible));
      }

      const wy  = row * tileSize;
      const lbl = this.toColumnLabel(row + 1);

      this.leftLabels[ri]
        .setText(lbl).setFontSize(this.currentLabelFontSize).setScale(textScale)
        .setPosition(leftX, wy).setVisible(true);

      this.rightLabels[ri]
        .setText(lbl).setFontSize(this.currentLabelFontSize).setScale(textScale)
        .setPosition(rightX, wy).setVisible(true);

      ri++;
    }
    for (let i = ri; i < this.leftLabels.length; i++) {
      this.leftLabels[i].setVisible(false);
      this.rightLabels[i].setVisible(false);
    }
  }

  // ─── Helpers ─────────────────────────────────────────────────────────────

  private toColumnLabel(n: number): string {
    let s = '';
    while (n > 0) {
      n--;
      s = String.fromCharCode(65 + (n % 26)) + s;
      n = Math.floor(n / 26);
    }
    return s;
  }

  public toggleGrid(visible: boolean) {
    this.gridVisible = visible;
    this.gridGraphics.setVisible(visible);
    [...this.topLabels, ...this.bottomLabels, ...this.leftLabels, ...this.rightLabels]
      .forEach(t => t.setVisible(visible));
  }

  public destroy() {
    this.destroyLabelPool();
    this.tileGraphics.destroy();
    this.gridGraphics.destroy();
  }
}
