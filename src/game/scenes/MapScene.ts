import * as Phaser from 'phaser';
import { IslandGenerator } from '../generation/islands';
import { MapRenderer } from '../rendering/renderMap';
import { MapData } from '../types';

export class MapScene extends Phaser.Scene {
  private generator!: IslandGenerator;
  private renderer!: MapRenderer;
  private currentMap!: MapData;
  private isGridVisible: boolean = true;
  private isDebugMode: boolean = false;
  private controls!: Phaser.Cameras.Scene2D.Camera;
  
  // Config
  private readonly TILE_SIZE = 16;
  private readonly MAP_WIDTH = 320;
  private readonly MAP_HEIGHT = 200;
  
  private isDragging = false;
  private dragStartX = 0;
  private dragStartY = 0;

  constructor() {
    super({ key: 'MapScene' });
  }

  create() {
    // 1. Setup Generator
    this.generator = new IslandGenerator({
      width: this.MAP_WIDTH,
      height: this.MAP_HEIGHT,
      tileSize: this.TILE_SIZE,
      minLandCurrent: 0.05, // Very scarce land
      maxLandCurrent: 0.25
    });

    // 2. Setup Renderer
    this.renderer = new MapRenderer(this, this.TILE_SIZE);

    // 3. Setup Camera & Controls
    this.setupCamera();
    this.setupInput();

    // 4. Generate Initial Map
    this.generateMap(Math.random().toString(36).substring(7));
  }

  update(time: number, delta: number) {
    this.handleCameraMovement(delta);
    if (this.renderer && this.isGridVisible) {
      this.renderer.updateGrid(this.controls.zoom);
    }
  }

  private setupCamera() {
    this.controls = this.cameras.main;
    this.controls.centerOn((this.MAP_WIDTH * this.TILE_SIZE) / 2, (this.MAP_HEIGHT * this.TILE_SIZE) / 2);
    this.controls.setZoom(1.5);
    
    // Mouse Wheel Zoom
    this.input.on('wheel', (pointer: Phaser.Input.Pointer, gameObjects: any, deltaX: number, deltaY: number, deltaZ: number) => {
      const zoom = this.controls.zoom;
      const newZoom = Phaser.Math.Clamp(zoom - deltaY * 0.001, 0.5, 4);
      this.controls.setZoom(newZoom);
    });

    // Mouse Drag Pan
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
        if (pointer.button === 0) { // Left click
            this.isDragging = true;
            this.dragStartX = pointer.x;
            this.dragStartY = pointer.y;
        }
    });

    this.input.on('pointerup', () => {
        this.isDragging = false;
    });

    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
        if (this.isDragging) {
            this.controls.scrollX -= (pointer.x - this.dragStartX) / this.controls.zoom;
            this.controls.scrollY -= (pointer.y - this.dragStartY) / this.controls.zoom;
            this.dragStartX = pointer.x;
            this.dragStartY = pointer.y;
        }
    });
  }

  private handleCameraMovement(delta: number) {
    const cursors = this.input.keyboard?.createCursorKeys();
    const keys = this.input.keyboard?.addKeys('W,A,S,D') as any;
    const speed = 0.5 * delta / this.controls.zoom;

    if (cursors?.left.isDown || keys.A.isDown) {
      this.controls.scrollX -= speed;
    }
    if (cursors?.right.isDown || keys.D.isDown) {
      this.controls.scrollX += speed;
    }
    if (cursors?.up.isDown || keys.W.isDown) {
      this.controls.scrollY -= speed;
    }
    if (cursors?.down.isDown || keys.S.isDown) {
      this.controls.scrollY += speed;
    }
    
    // Zoom keys
    // @ts-ignore
    if (this.input.keyboard.checkDown(this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.PLUS), 50) || 
        // @ts-ignore
        this.input.keyboard.checkDown(this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.NUMPAD_ADD), 50)) {
       this.controls.setZoom(Math.min(4, this.controls.zoom + 0.1));
    }
    // @ts-ignore
    if (this.input.keyboard.checkDown(this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.MINUS), 50) || 
        // @ts-ignore
        this.input.keyboard.checkDown(this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.NUMPAD_SUBTRACT), 50)) {
       this.controls.setZoom(Math.max(0.5, this.controls.zoom - 0.1));
    }
  }

  private setupInput() {
    this.input.keyboard?.on('keydown-R', () => {
      this.generateMap(Math.random().toString(36).substring(7));
    });

    this.input.keyboard?.on('keydown-S', () => {
      const seed = window.prompt("Enter seed:");
      if (seed) {
        this.generateMap(seed);
      }
    });

    this.input.keyboard?.on('keydown-G', () => {
      this.isGridVisible = !this.isGridVisible;
      this.renderer.toggleGrid(this.isGridVisible);
    });

    this.input.keyboard?.on('keydown-D', () => {
      this.isDebugMode = !this.isDebugMode;
      this.renderer.setDebug(this.isDebugMode);
      this.renderer.draw(this.currentMap);
      this.renderer.toggleGrid(this.isGridVisible); // restore grid if needed
    });
  }

  private generateMap(seed: string) {
    this.currentMap = this.generator.generate(seed);
    this.renderer.draw(this.currentMap);
    this.renderer.toggleGrid(this.isGridVisible);
    this.updateUI();
  }

  private updateUI() {
    const seedEl = document.getElementById('seed-display');
    const statsEl = document.getElementById('stats-display');
    
    if (seedEl) seedEl.innerText = `Seed: ${this.currentMap.seed}`;
    if (statsEl) {
       const coverage = ((this.currentMap.landCount / (this.currentMap.width * this.currentMap.height)) * 100).toFixed(1);
       statsEl.innerHTML = `Size: ${this.currentMap.width}x${this.currentMap.height}<br/>` +
                           `Land: ${this.currentMap.landCount} (${coverage}%)<br/>` + 
                           `Water: ${this.currentMap.waterCount}`;
    }
  }
}
