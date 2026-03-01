export enum TileType {
  WATER = 0,
  LAND = 1
}

export interface MapData {
  width: number;
  height: number;
  tiles: TileType[];
  owners?: number[]; // 0: None, 1: Left, 2: Right, 3: Center
  seed: string;
  landCount: number;
  waterCount: number;
}
