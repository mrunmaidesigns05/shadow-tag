/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface PositionRecord {
  x: number;
  y: number;
  vx: number;
  vy: number;
  time: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  alpha: number;
  size: number;
  life: number;
  maxLife: number;
  type: 'trail' | 'shard' | 'explosion' | 'glitch';
}

export interface TemporalShard {
  id: string;
  x: number;
  y: number;
  radius: number;
  pulse: number;
  glowing: boolean;
  value: number; // in seconds of delay added or score bonus
}

export interface GameSettings {
  maxPlayerSpeed: number;
  acceleration: number;
  friction: number;
  baseDelay: number; // in seconds
  minDelay: number;  // in seconds
  difficultyInterval: number; // in seconds
  difficultyStep: number;     // in seconds
  showPath: boolean;
  pulseIntensity: number;
  audioOn: boolean;
  isometricView: boolean;
}

export type GameState = 'START' | 'PLAYING' | 'GAMEOVER' | 'PAUSED' | 'VICTORY';
