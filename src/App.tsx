/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { 
  Play, 
  RotateCcw, 
  Settings, 
  Volume2, 
  VolumeX, 
  Info, 
  Sparkles, 
  RotateCw, 
  ShieldAlert, 
  LayoutGrid, 
  Tv, 
  Sliders, 
  Gamepad2, 
  HelpCircle,
  Clock,
  History
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  GameState, 
  GameSettings, 
  PositionRecord, 
  Particle, 
  TemporalShard 
} from './types';
import { gameAudio } from './utils/audio';

// Default initial game variables
const DEFAULT_SETTINGS: GameSettings = {
  maxPlayerSpeed: 4.8,
  acceleration: 0.38,
  friction: 0.12, // glide coefficient
  baseDelay: 2.0, // seconds
  minDelay: 0.8,  // absolute difficulty ceiling limit
  difficultyInterval: 15, // seconds between surges
  difficultyStep: 0.20,   // amount delay decreases per surge
  showPath: true,
  pulseIntensity: 1.0,
  audioOn: true,
  isometricView: false
};

const VIEWPORT_WIDTH = 800;
const VIEWPORT_HEIGHT = 500;

export default function App() {
  // Game States
  const [gameState, setGameState] = useState<GameState>('START');
  const [settings, setSettings] = useState<GameSettings>(DEFAULT_SETTINGS);
  const [highScore, setHighScore] = useState<number>(0);
  const [currentTimeText, setCurrentTimeText] = useState<string>('00:00.00');
  const [highScoreText, setHighScoreText] = useState<string>('00:00.00');
  const [displayDelay, setDisplayDelay] = useState<number>(DEFAULT_SETTINGS.baseDelay);
  const [shardCount, setShardCount] = useState<number>(0);
  const [dashEnergy, setDashEnergy] = useState<number>(100);
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [showInstructions, setShowInstructions] = useState<boolean>(false);
  
  // Alert overlay feedback state (e.g. "SURGE INCOMING")
  const [alertText, setAlertText] = useState<string | null>(null);
  const [alertType, setAlertType] = useState<'danger' | 'warning' | 'success'>('warning');

  // Canvas and audio nodes
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const gameLoopRef = useRef<number | null>(null);

  // References holding game loops variable data (prevents React hook closures stale-data)
  const settingsRef = useRef<GameSettings>(DEFAULT_SETTINGS);
  const gameStateRef = useRef<GameState>('START');
  const playerRef = useRef<{ x: number; y: number; vx: number; vy: number }>({ x: 400, y: 250, vx: 0, vy: 0 });
  const shadowRef = useRef<{ x: number; y: number; vx: number; vy: number; delay: number }>({ x: 400, y: 250, vx: 0, vy: 0, delay: DEFAULT_SETTINGS.baseDelay });
  const playerHistoryRef = useRef<PositionRecord[]>([]);
  const particlesRef = useRef<Particle[]>([]);
  const shardsRef = useRef<TemporalShard[]>([]);
  const keysPressedRef = useRef<{ [key: string]: boolean }>({});
  const dashEnergyRef = useRef<number>(100);
  const wasSprintingRef = useRef<boolean>(false);
  
  // Performance and timers data
  const playStartTimeRef = useRef<number>(0);
  const accumPausedTimeRef = useRef<number>(0);
  const pauseInstanceStartTimeRef = useRef<number>(0);
  const totalPlayTimeRef = useRef<number>(0); // in miliseconds
  const lastSurgeTimeRef = useRef<number>(0);  // miliseconds since playStartTime
  
  // Screen shakes and glitch flags
  const shakeDurationRef = useRef<number>(0);
  const shakeIntensityRef = useRef<number>(0);
  const isDeadRef = useRef<boolean>(false);
  const frameCountRef = useRef<number>(0);

  // Sync settings react state to mutable settings ref
  useEffect(() => {
    settingsRef.current = settings;
    gameAudio.setMute(!settings.audioOn);
  }, [settings]);

  // Sync gameState react state to mutable state ref
  useEffect(() => {
    gameStateRef.current = gameState;
  }, [gameState]);

  // Load High Score on mount
  useEffect(() => {
    const stored = localStorage.getItem('shadow_tag_highscore_ms');
    if (stored) {
      const ms = parseInt(stored, 10);
      setHighScore(ms);
      setHighScoreText(formatMsToTime(ms));
    } else {
      setHighScoreText('00:00.00');
    }
  }, []);

  // Set an in-game flash alert with decay
  const triggerAlert = useCallback((text: string, type: 'danger' | 'warning' | 'success' = 'warning', durationMs = 2500) => {
    setAlertText(text);
    setAlertType(type);
    
    // Trigger audio visual feedback
    if (type === 'danger' || type === 'warning') {
      shakeDurationRef.current = 15;
      shakeIntensityRef.current = 7;
      gameAudio.playDifficultyIncreaseSound();
    }

    const timer = setTimeout(() => {
      setAlertText((prev) => (prev === text ? null : prev));
    }, durationMs);
    return () => clearTimeout(timer);
  }, []);

  // Format Elapsed milliseconds into MM:SS.CC (Minutes:Seconds.Centiseconds)
  const formatMsToTime = (ms: number): string => {
    if (isNaN(ms) || ms <= 0) return '00:00.00';
    const totalSecs = ms / 1000;
    const minutes = Math.floor(totalSecs / 60);
    const seconds = Math.floor(totalSecs % 60);
    const centiseconds = Math.floor((ms % 1000) / 10);
    
    const mStr = minutes.toString().padStart(2, '0');
    const sStr = seconds.toString().padStart(2, '0');
    const cStr = centiseconds.toString().padStart(2, '0');
    return `${mStr}:${sStr}.${cStr}`;
  };

  // Keyboard listeners binding
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      keysPressedRef.current[key] = true;

      // Handle pause binding
      if (e.key === ' ' || e.key === 'Escape') {
        if (gameStateRef.current === 'PLAYING') {
          setGameState('PAUSED');
          pauseInstanceStartTimeRef.current = performance.now();
          gameAudio.stopAll();
        } else if (gameStateRef.current === 'PAUSED') {
          setGameState('PLAYING');
          const elapsedPause = performance.now() - pauseInstanceStartTimeRef.current;
          accumPausedTimeRef.current += elapsedPause;
          gameAudio.startAmbientDrone();
        }
        e.preventDefault();
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      keysPressedRef.current[key] = false;
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, []);

  // Spawn Temporal Shards randomly inside the map coordinates
  const spawnShards = (count: number) => {
    const padding = 50;
    const shards: TemporalShard[] = [];
    for (let i = 0; i < count; i++) {
      // Find a position far to the player to avoid auto-collecting on spawn
      let rx = padding + Math.random() * (VIEWPORT_WIDTH - padding * 2);
      let ry = padding + Math.random() * (VIEWPORT_HEIGHT - padding * 2);

      // Verify separation from player initially
      let dx = rx - playerRef.current.x;
      let dy = ry - playerRef.current.y;
      if (Math.sqrt(dx * dx + dy * dy) < 180) {
        // Shift away
        rx = (rx + 250) % (VIEWPORT_WIDTH - padding * 2) + padding;
        ry = (ry + 200) % (VIEWPORT_HEIGHT - padding * 2) + padding;
      }

      shards.push({
        id: Math.random().toString(36).substr(2, 9),
        x: rx,
        y: ry,
        radius: 8,
        pulse: 1.0,
        glowing: true,
        value: 0.15 // adds 0.15s to delay back
      });
    }
    return shards;
  };

  // Reset the game loop memory states
  const initGame = () => {
    // Unlocks browser audio
    gameAudio.unlock();

    // Setup initial positions
    playerRef.current = { x: 400, y: 250, vx: 0, vy: 0 };
    shadowRef.current = { 
      x: 400, 
      y: 250, 
      vx: 0, 
      vy: 0, 
      delay: settings.baseDelay 
    };

    // Pre-populate initial player positions so the shadow starts gracefully
    playerHistoryRef.current = [];
    const now = performance.now();
    for (let i = 0; i < 40; i++) {
      playerHistoryRef.current.push({
        x: 400,
        y: 250,
        vx: 0,
        vy: 0,
        time: now - (40 - i) * 33 // 33ms gaps
      });
    }

    particlesRef.current = [];
    shardsRef.current = spawnShards(2);
    keysPressedRef.current = {};
    dashEnergyRef.current = 100;
    setDashEnergy(100);
    wasSprintingRef.current = false;
    
    // Performance metrics refs
    playStartTimeRef.current = now;
    accumPausedTimeRef.current = 0;
    pauseInstanceStartTimeRef.current = 0;
    totalPlayTimeRef.current = 0;
    lastSurgeTimeRef.current = 0;
    isDeadRef.current = false;
    shakeDurationRef.current = 0;

    setShardCount(0);
    setDisplayDelay(settings.baseDelay);
    setCurrentTimeText('00:00.00');

    // Trigger state transition
    setGameState('PLAYING');
    
    // Start audio ambient dark loops
    setTimeout(() => {
      gameAudio.startAmbientDrone();
    }, 100);

    triggerAlert('TIMELINE DEPLOYED - RUN!', 'success');
  };

  const handleGameOver = (finalTimeMs: number) => {
    gameLoopRef.current = null;
    isDeadRef.current = true;
    setGameState('GAMEOVER');

    // Synthesis dramatic collapse audio
    gameAudio.playCollisionSound();

    // Check High score
    if (finalTimeMs > highScore) {
      localStorage.setItem('shadow_tag_highscore_ms', finalTimeMs.toString());
      setHighScore(finalTimeMs);
      setHighScoreText(formatMsToTime(finalTimeMs));
      triggerAlert('NEW HIGH TEMPORAL SURVIVAL SCORE!', 'success', 4000);
    }
  };

  const handleGameVictory = (finalTimeMs: number) => {
    gameLoopRef.current = null;
    setGameState('VICTORY');

    // Synthesis majestic victory sequence audio
    gameAudio.playVictorySound();

    // Save final victory 2 min high score if it tops previous record
    if (finalTimeMs > highScore) {
      localStorage.setItem('shadow_tag_highscore_ms', finalTimeMs.toString());
      setHighScore(finalTimeMs);
      setHighScoreText(formatMsToTime(finalTimeMs));
    }
    triggerAlert('TIME PARADOX RESOLVED - VICTORY!', 'success', 5000);
  };

  // MAIN PHYSICS GAME TICK & RENDER CHAIN
  const runGameFrame = () => {
    if (gameStateRef.current !== 'PLAYING') {
      // Loop is idle/paused, but we still reschedule or wait
      gameLoopRef.current = requestAnimationFrame(runGameFrame);
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) {
      gameLoopRef.current = requestAnimationFrame(runGameFrame);
      return;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      gameLoopRef.current = requestAnimationFrame(runGameFrame);
      return;
    }

    const now = performance.now();
    frameCountRef.current++;

    // Translate raw chronological progression subtracting accumulator pauses
    const absoluteElapsed = now - playStartTimeRef.current - accumPausedTimeRef.current;
    totalPlayTimeRef.current = absoluteElapsed;

    // Update Live timer texts
    setCurrentTimeText(formatMsToTime(absoluteElapsed));

    // CHECK VICTORY GOAL: 2 minutes (120,000 milliseconds)
    if (absoluteElapsed >= 120000) {
      handleGameVictory(120000);
      return;
    }

    // Handle Difficulty aggregation surges every X seconds
    const intervalMs = settings.difficultyInterval * 1000;
    const currentSurgesCount = Math.floor(absoluteElapsed / intervalMs);
    const targetShadowDelay = Math.max(
      settings.minDelay, 
      settings.baseDelay - currentSurgesCount * settings.difficultyStep
    );

    // Apply incremental transition curves toward the target delay values
    if (shadowRef.current.delay !== targetShadowDelay) {
      if (shadowRef.current.delay > targetShadowDelay) {
        // Decrease delay
        shadowRef.current.delay = Math.max(targetShadowDelay, shadowRef.current.delay - 0.005);
        setDisplayDelay(shadowRef.current.delay);
        
        // Surge threshold reached
        const lastRecordedSurgeCount = Math.floor(lastSurgeTimeRef.current / intervalMs);
        if (currentSurgesCount > lastRecordedSurgeCount) {
          lastSurgeTimeRef.current = absoluteElapsed;
          triggerAlert(`AGGRESSION SURGE: SHADOW MEMORY SHUTTERED TO ${targetShadowDelay.toFixed(2)}s!`, 'danger');
        }
      } else {
        // Increase delay (recovered via shard collectibles)
        shadowRef.current.delay = Math.min(settings.baseDelay, shadowRef.current.delay + 0.01);
        setDisplayDelay(shadowRef.current.delay);
      }
    }

    // --- ACCELERATED MOVEMENT PHYSICS & COGNITIVE SPRINT [SHIFT] ---
    const keys = keysPressedRef.current;
    const player = playerRef.current;
    const shadow = shadowRef.current;

    // Verify if player is moving from key inputs
    const isMovingInput = keys['w'] || keys['arrowup'] || keys['s'] || keys['arrowdown'] || keys['a'] || keys['arrowleft'] || keys['d'] || keys['arrowright'];
    const isSprinting = keys['shift'] && dashEnergyRef.current > 0 && isMovingInput;

    // Update sprint drive indicator states
    if (isSprinting) {
      dashEnergyRef.current = Math.max(0, dashEnergyRef.current - 1.25); // consume sprint fuel
      if (!wasSprintingRef.current) {
        gameAudio.playDashSound();
        wasSprintingRef.current = true;
      }
    } else {
      dashEnergyRef.current = Math.min(100, dashEnergyRef.current + 0.38); // recharge sprint fuel
      if (wasSprintingRef.current && !keys['shift']) {
        wasSprintingRef.current = false;
      }
    }
    // Update react status display occasionally or on frames
    setDashEnergy(Math.floor(dashEnergyRef.current));

    let ax = 0;
    let ay = 0;
    const accel = isSprinting ? settings.acceleration * 1.8 : settings.acceleration;
    if (keys['w'] || keys['arrowup']) ay -= accel;
    if (keys['s'] || keys['arrowdown']) ay += accel;
    if (keys['a'] || keys['arrowleft']) ax -= accel;
    if (keys['d'] || keys['arrowright']) ax += accel;

    // Diagonal speed damping normalization
    if (ax !== 0 && ay !== 0) {
      const normalizer = 0.7071;
      ax *= normalizer;
      ay *= normalizer;
    }

    // Velocity vectors addition
    player.vx += ax;
    player.vy += ay;

    // Max speed limits clamping with sprint drives
    const currentMaxSpeed = isSprinting ? settings.maxPlayerSpeed * 1.6 : settings.maxPlayerSpeed;
    const currentSpeed = Math.sqrt(player.vx * player.vx + player.vy * player.vy);
    if (currentSpeed > currentMaxSpeed) {
      player.vx = (player.vx / currentSpeed) * currentMaxSpeed;
      player.vy = (player.vy / currentSpeed) * currentMaxSpeed;
    }

    // Fluid deceleration slide mechanics (friction friction)
    player.vx *= (1 - settings.friction);
    player.vy *= (1 - settings.friction);

    // Compute final movement coordinates
    let nextX = player.x + player.vx;
    let nextY = player.y + player.vy;

    // Boundary crash wall logic
    const pr = 13; // player radius
    if (nextX < pr) { nextX = pr; player.vx = 0; }
    if (nextX > VIEWPORT_WIDTH - pr) { nextX = VIEWPORT_WIDTH - pr; player.vx = 0; }
    if (nextY < pr) { nextY = pr; player.vy = 0; }
    if (nextY > VIEWPORT_HEIGHT - pr) { nextY = VIEWPORT_HEIGHT - pr; player.vy = 0; }

    player.x = nextX;
    player.y = nextY;

    // Save instant coordinates into memory arrays
    playerHistoryRef.current.push({
      x: player.x,
      y: player.y,
      vx: player.vx,
      vy: player.vy,
      time: now
    });

    // Keep history clean to avoid memory leaking
    const maxMemoryMs = Math.max(5000, settings.baseDelay * 1000 + 1000);
    const historyCleanCutoff = now - maxMemoryMs;
    while (playerHistoryRef.current.length > 5 && playerHistoryRef.current[0].time < historyCleanCutoff) {
      playerHistoryRef.current.shift();
    }

    // --- REPLAY SHADOW MOVEMENT FRAME ---
    const shadowDelayMs = shadow.delay * 1000;
    const targetPlaybackTime = now - shadowDelayMs;
    const history = playerHistoryRef.current;

    // Check if enough time has elapsed to start shadow movement
    const sessionElapsed = now - playStartTimeRef.current - accumPausedTimeRef.current;
    const stasisDurationMs = 2000; // 2 seconds stasis portal countdown at start

    if (sessionElapsed < stasisDurationMs) {
      // Locked in stasis vortex at origin
      shadow.x = 400;
      shadow.y = 250;
      shadow.vx = 0;
      shadow.vy = 0;

      // Portal cosmic stasis particles
      if (frameCountRef.current % 3 === 0) {
        const angle = Math.random() * Math.PI * 2;
        const radius = 30 + Math.random() * 25;
        particlesRef.current.push({
          x: 400 + Math.cos(angle) * radius,
          y: 250 + Math.sin(angle) * radius,
          vx: -Math.cos(angle) * 1.5,
          vy: -Math.sin(angle) * 1.5,
          color: '#ff0055',
          alpha: 0.9,
          size: Math.random() * 3 + 1.5,
          life: 0,
          maxLife: 25,
          type: 'glitch'
        });
      }
    } else {
      // Look up target location in history using safe binary interpolation search
      if (history.length >= 2) {
        let bestIndex = 0;
        
        // Find adjacent history brackets containing the target playback timestamp
        if (targetPlaybackTime <= history[0].time) {
          // Beyond oldest tracked history, hold at oldest point
          shadow.x = history[0].x;
          shadow.y = history[0].y;
          shadow.vx = history[0].vx;
          shadow.vy = history[0].vy;
        } else if (targetPlaybackTime >= history[history.length - 1].time) {
          // Beyond newest history, tail player position directly
          shadow.x = history[history.length - 1].x;
          shadow.y = history[history.length - 1].y;
          shadow.vx = history[history.length - 1].vx;
          shadow.vy = history[history.length - 1].vy;
        } else {
          // Binary searching the timestamp gap
          let low = 0;
          let high = history.length - 1;
          while (low <= high) {
            const mid = Math.floor((low + high) / 2);
            if (history[mid].time === targetPlaybackTime) {
              bestIndex = mid;
              break;
            } else if (history[mid].time < targetPlaybackTime) {
              bestIndex = mid;
              low = mid + 1;
            } else {
              high = mid - 1;
            }
          }

          // Fractional weight interpolation for ultra silken moving frame loops
          const p1 = history[bestIndex];
          const p2 = history[bestIndex + 1] || p1;
          const timeDiff = p2.time - p1.time;
          const ratio = timeDiff > 0 ? (targetPlaybackTime - p1.time) / timeDiff : 0;

          shadow.x = p1.x + (p2.x - p1.x) * ratio;
          shadow.y = p1.y + (p2.y - p1.y) * ratio;
          shadow.vx = p1.vx + (p2.vx - p1.vx) * ratio;
          shadow.vy = p1.vy + (p2.vy - p1.vy) * ratio;
        }
      }
    }

    // --- MANAGE TEMPORAL SHARD COLLECTIBLES ---
    const shards = shardsRef.current;
    for (let s = shards.length - 1; s >= 0; s--) {
      const shard = shards[s];
      shard.pulse += 0.04;
      
      // Radial collision with collectible node
      const sdx = player.x - shard.x;
      const sdy = player.y - shard.y;
      const distanceToShard = Math.sqrt(sdx * sdx + sdy * sdy);
      
      if (distanceToShard < pr + shard.radius) {
        // Collect!
        shards.splice(s, 1);
        setShardCount((c) => c + 1);

        // Sound & Particle Burst feedback
        gameAudio.playShardCollectSound();
        triggerAlert('TEMPORAL FLOW STEADIED (+0.15s SHADOW RECOIL)', 'success', 1800);

        // Recover shadow delay time
        shadowRef.current.delay = Math.min(settingsRef.current.baseDelay, shadowRef.current.delay + shard.value);
        setDisplayDelay(shadowRef.current.delay);

        // Burst particles
        for (let p = 0; p < 24; p++) {
          const angle = Math.random() * Math.PI * 2;
          const speed = 2 + Math.random() * 4;
          particlesRef.current.push({
            x: shard.x,
            y: shard.y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            color: '#facc15',
            alpha: 1.0,
            size: Math.random() * 4 + 2,
            life: 0,
            maxLife: 35 + Math.random() * 20,
            type: 'shard'
          });
        }

        // Spawn replacement shard elsewhere
        const replacement = spawnShards(1)[0];
        shards.push(replacement);
      }
    }

    // --- CHECK COLLISION ENCOUNTER DEATH ---
    const dx = player.x - shadow.x;
    const dy = player.y - shadow.y;
    const distanceToShadow = Math.sqrt(dx * dx + dy * dy);

    // Update Proximity sound warning rate dynamics
    const proximityRatio = Math.max(0, Math.min(1, (distanceToShadow - 25) / 300));
    gameAudio.updateHeartbeat(proximityRatio, sessionElapsed >= stasisDurationMs);

    // Hard collider overlap threshold triggered
    if (sessionElapsed >= stasisDurationMs && distanceToShadow < (pr + 12)) {
      // Impact explosion creation
      for (let p = 0; p < 60; p++) {
        const angle = Math.random() * Math.PI * 2;
        const velSpeed = 1 + Math.random() * 7;
        particlesRef.current.push({
          x: player.x,
          y: player.y,
          vx: Math.cos(angle) * velSpeed,
          vy: Math.sin(angle) * velSpeed,
          color: p % 2 === 0 ? '#ff003c' : '#7d12ff',
          alpha: 1.0,
          size: Math.random() * 6 + 2,
          life: 0,
          maxLife: 50 + Math.random() * 30,
          type: 'explosion'
        });
      }

      handleGameOver(absoluteElapsed);
      return;
    }

    // --- SPAWN TRAIL DUSTS ---
    // Player glowing white dust emission
    if (frameCountRef.current % 2 === 0 && currentSpeed > 0.4) {
      particlesRef.current.push({
        x: player.x + (Math.random() - 0.5) * 8,
        y: player.y + (Math.random() - 0.5) * 8,
        vx: -player.vx * 0.25 + (Math.random() - 0.5) * 0.4,
        vy: -player.vy * 0.25 + (Math.random() - 0.5) * 0.4,
        color: '#ffffff',
        alpha: 0.75,
        size: Math.random() * 4.5 + 1.5,
        life: 0,
        maxLife: 18 + Math.random() * 12,
        type: 'trail'
      });
    }

    // Additional electric glowing cyan sparks during active sprint
    if (isSprinting && frameCountRef.current % 1 === 0 && currentSpeed > 0.4) {
      particlesRef.current.push({
        x: player.x + (Math.random() - 0.5) * 6,
        y: player.y + (Math.random() - 0.5) * 6,
        vx: -player.vx * 0.35 + (Math.random() - 0.5) * 0.8,
        vy: -player.vy * 0.35 + (Math.random() - 0.5) * 0.8,
        color: '#00f0ff',
        alpha: 0.9,
        size: Math.random() * 3.5 + 1.5,
        life: 0,
        maxLife: 15 + Math.random() * 10,
        type: 'trail'
      });
    }

    // Shadow glitch particle emission
    if (sessionElapsed >= stasisDurationMs && frameCountRef.current % 2 === 0) {
      particlesRef.current.push({
        x: shadow.x + (Math.random() - 0.5) * 16,
        y: shadow.y + (Math.random() - 0.5) * 16,
        vx: (Math.random() - 0.5) * 1.6,
        vy: (Math.random() - 0.5) * 1.6,
        color: Math.random() > 0.4 ? '#ff003c' : '#bd00ff',
        alpha: 0.85,
        size: Math.random() * 5 + 2,
        life: 0,
        maxLife: 25 + Math.random() * 15,
        type: 'glitch'
      });
    }

    // --- RENDERING ROUTINES ---
    // Handle screen vibration translations
    ctx.save();
    if (shakeDurationRef.current > 0) {
      const shakeX = (Math.random() - 0.5) * shakeIntensityRef.current;
      const shakeY = (Math.random() - 0.5) * shakeIntensityRef.current;
      ctx.translate(shakeX, shakeY);
      shakeDurationRef.current--;
    }

    // Clear Screen Canvas
    ctx.fillStyle = '#0a0a0f';
    ctx.fillRect(0, 0, VIEWPORT_WIDTH, VIEWPORT_HEIGHT);

    // Render Grid lines
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.02)';
    ctx.lineWidth = 1;

    // Static angled diamond grids or standard rectangular layouts
    if (settings.isometricView) {
      const isogridSpacing = 50;
      ctx.strokeStyle = 'rgba(255, 0, 60, 0.035)';
      ctx.lineWidth = 1;
      
      // Diagonal slant lines matching reference layout
      for (let x = -VIEWPORT_HEIGHT; x < VIEWPORT_WIDTH + VIEWPORT_HEIGHT; x += isogridSpacing) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x - VIEWPORT_HEIGHT, VIEWPORT_HEIGHT);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x + VIEWPORT_HEIGHT, VIEWPORT_HEIGHT);
        ctx.stroke();
      }
    } else {
      // Standard responsive cyber grid
      const gridSpacing = 40;
      for (let x = 0; x < VIEWPORT_WIDTH; x += gridSpacing) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, VIEWPORT_HEIGHT);
        ctx.stroke();
      }
      for (let y = 0; y < VIEWPORT_HEIGHT; y += gridSpacing) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(VIEWPORT_WIDTH, y);
        ctx.stroke();
      }
    }

    // Drawing outer boundary walls
    ctx.strokeStyle = 'rgba(0, 180, 255, 0.15)';
    ctx.lineWidth = 2;
    ctx.strokeRect(0, 0, VIEWPORT_WIDTH, VIEWPORT_HEIGHT);
    // Render soft glowing cyan corners
    ctx.strokeStyle = '#00f0ff';
    ctx.lineWidth = 4;
    const cornerLength = 20;
    // Top-left
    ctx.beginPath(); ctx.moveTo(0, cornerLength); ctx.lineTo(0,0); ctx.lineTo(cornerLength, 0); ctx.stroke();
    // Top-right
    ctx.beginPath(); ctx.moveTo(VIEWPORT_WIDTH, cornerLength); ctx.lineTo(VIEWPORT_WIDTH, 0); ctx.lineTo(VIEWPORT_WIDTH - cornerLength, 0); ctx.stroke();
    // Bottom-left
    ctx.beginPath(); ctx.moveTo(0, VIEWPORT_HEIGHT - cornerLength); ctx.lineTo(0, VIEWPORT_HEIGHT); ctx.lineTo(cornerLength, VIEWPORT_HEIGHT); ctx.stroke();
    // Bottom-right
    ctx.beginPath(); ctx.moveTo(VIEWPORT_WIDTH, VIEWPORT_HEIGHT - cornerLength); ctx.lineTo(VIEWPORT_WIDTH, VIEWPORT_HEIGHT); ctx.lineTo(VIEWPORT_WIDTH - cornerLength, VIEWPORT_HEIGHT); ctx.stroke();

    // --- DRAW RIBBON CHRONO WAYPOINTS TRAIL ---
    if (settings.showPath && history.length >= 2) {
      // Find history entries relative to current shadow playback position
      let shadowHistoryIndex = 0;
      for (let h = 0; h < history.length; h++) {
        if (history[h].time >= targetPlaybackTime) {
          shadowHistoryIndex = h;
          break;
        }
      }

      // Draw Extinguished / Spent Trail (faded dormant past)
      ctx.beginPath();
      ctx.strokeStyle = 'rgba(100, 50, 150, 0.08)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 6]);
      for (let i = 0; i <= shadowHistoryIndex; i++) {
        if (i === 0) ctx.moveTo(history[i].x, history[i].y);
        else ctx.lineTo(history[i].x, history[i].y);
      }
      ctx.stroke();
      ctx.setLineDash([]); // clear dash

      // Draw Glowing Active Trail (Hazard: coming down the wire)
      ctx.beginPath();
      ctx.strokeStyle = 'rgba(255, 0, 60, 0.85)';
      ctx.lineWidth = 3.2;
      
      // Canvas Shadow glow
      ctx.shadowColor = '#ff003c';
      ctx.shadowBlur = 8;
      
      for (let i = shadowHistoryIndex; i < history.length; i++) {
        if (i === shadowHistoryIndex) ctx.moveTo(history[i].x, history[i].y);
        else ctx.lineTo(history[i].x, history[i].y);
      }
      ctx.stroke();
      ctx.shadowBlur = 0; // turn off glow for performance

      // Render flowing Timing crumb white circles inside history indices
      // Draw a crumb indicator every ~500ms of active trailing history
      const timeStepMs = 500;
      let nextTargetStep = targetPlaybackTime + timeStepMs;
      for (let i = shadowHistoryIndex; i < history.length; i++) {
        if (history[i].time >= nextTargetStep) {
          ctx.beginPath();
          ctx.arc(history[i].x, history[i].y, 10, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
          ctx.lineWidth = 1.2;
          ctx.stroke();
          nextTargetStep += timeStepMs;
        }
      }
    }

    // --- WRITE COLLECTIBLE TEMPORAL SHARDS ---
    shards.forEach((shard) => {
      ctx.save();
      ctx.translate(shard.x, shard.y);
      
      // Golden glowing visual pulse
      const radWeight = Math.sin(shard.pulse) * 4;
      const pulsingGlowRadius = shard.radius + radWeight;

      ctx.beginPath();
      ctx.arc(0, 0, pulsingGlowRadius * 2, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(250, 204, 21, 0.12)';
      ctx.fill();

      // Draw Diamond structure
      ctx.rotate(shard.pulse * 0.4);
      ctx.beginPath();
      ctx.moveTo(0, -pulsingGlowRadius);
      ctx.lineTo(pulsingGlowRadius * 0.7, 0);
      ctx.lineTo(0, pulsingGlowRadius);
      ctx.lineTo(-pulsingGlowRadius * 0.7, 0);
      ctx.closePath();
      
      ctx.shadowColor = '#eab308';
      ctx.shadowBlur = 10;
      ctx.fillStyle = '#facc15';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      
      ctx.restore();
    });

    // --- UPDATE & RENDERING ALL ACTIVE PARTICLES ---
    const particles = particlesRef.current;
    for (let p = particles.length - 1; p >= 0; p--) {
      const part = particles[p];
      part.life++;
      part.x += part.vx;
      part.y += part.vy;
      part.alpha = 1 - part.life / part.maxLife;

      if (part.life >= part.maxLife) {
        particles.splice(p, 1);
        continue;
      }

      ctx.save();
      ctx.globalAlpha = part.alpha;
      ctx.fillStyle = part.color;

      if (part.type === 'glitch') {
        // Squared glitch matrix bits
        const sizeRatio = (1 - part.life / part.maxLife);
        ctx.fillRect(part.x - part.size / 2, part.y - part.size / 2, part.size * sizeRatio, part.size * sizeRatio);
      } else if (part.type === 'trail') {
        ctx.beginPath();
        ctx.arc(part.x, part.y, part.size * (1 - part.life / part.maxLife), 0, Math.PI * 2);
        ctx.fill();
      } else if (part.type === 'shard') {
        // Floating diamond flakes
        ctx.rotate(part.life * 0.05);
        ctx.fillRect(part.x - part.size / 2, part.y - part.size / 2, part.size, part.size);
      } else {
        // Circular explosion sparks
        ctx.beginPath();
        ctx.arc(part.x, part.y, part.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // --- RENDER PLAYER AVATAR ---
    // Neon white outer ring
    ctx.save();
    ctx.beginPath();
    ctx.arc(player.x, player.y, 13, 0, Math.PI * 2);
    ctx.shadowColor = '#ffffff';
    ctx.shadowBlur = 14;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Central core visual glow point
    ctx.restore();
    ctx.beginPath();
    ctx.arc(player.x, player.y, 4, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();

    // --- RENDER SHADOW AVATAR ---
    // In stasis portal or free tracking
    if (sessionElapsed < stasisDurationMs) {
      // Swipe stasis portal vortex
      const portalPulse = Math.sin(now * 0.015) * 6;
      ctx.beginPath();
      ctx.arc(400, 250, 28 + portalPulse, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255, 0, 80, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 8]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Draw Core swirling stasis core
      ctx.beginPath();
      ctx.arc(400, 250, 10, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 0, 70, 0.4)';
      ctx.fill();

      // Countdown floating metrics text
      ctx.fillStyle = '#ff0055';
      ctx.font = 'bold 12px "Share Tech Mono", monospace';
      ctx.textAlign = 'center';
      const secLeft = Math.max(0, (stasisDurationMs - sessionElapsed) / 1000).toFixed(1);
      ctx.fillText(`STASIS ${secLeft}s`, 400, 230);
    } else {
      // Pulsate outline Glitchy Red Shadow circle
      ctx.save();
      const shakeRate = distanceToShadow < 110 ? 8 : 2.5;
      const glitchX = (Math.random() - 0.5) * shakeRate;
      const glitchY = (Math.random() - 0.5) * shakeRate;
      
      // Glowing shadow envelope
      ctx.beginPath();
      ctx.arc(shadow.x + glitchX, shadow.y + glitchY, 13, 0, Math.PI * 2);
      ctx.shadowColor = '#ff003c';
      ctx.shadowBlur = 15;
      ctx.strokeStyle = '#ff0055';
      ctx.lineWidth = 3.5;
      ctx.stroke();
      ctx.restore();

      // Internal distorted core
      ctx.beginPath();
      ctx.arc(shadow.x - glitchX * 0.5, shadow.y - glitchY * 0.5, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#ff003c';
      ctx.fill();

      // Draw floating T-X.XS container card tag to mimic screenshot
      ctx.save();
      const tagText = `T-${shadow.delay.toFixed(1)}s`;
      ctx.font = '11px "Share Tech Mono", monospace';
      const textWidth = ctx.measureText(tagText).width;
      
      // Floating offset above avatar
      const tx = shadow.x;
      const ty = shadow.y - 25;

      // Card boundary box
      ctx.fillStyle = 'rgba(255, 0, 60, 0.16)';
      ctx.strokeStyle = '#ff003c';
      ctx.lineWidth = 1;
      ctx.fillRect(tx - textWidth / 2 - 5, ty - 12, textWidth + 10, 16);
      ctx.strokeRect(tx - textWidth / 2 - 5, ty - 12, textWidth + 10, 16);

      // Render text string
      ctx.fillStyle = '#ff3366';
      ctx.textAlign = 'center';
      ctx.fillText(tagText, tx, ty);
      ctx.restore();
    }

    ctx.restore(); // reset screen translations

    // Requeue loop
    gameLoopRef.current = requestAnimationFrame(runGameFrame);
  };

  // Launch the animation core on PLAYING state start
  useEffect(() => {
    if (gameState === 'PLAYING') {
      if (!gameLoopRef.current) {
        gameLoopRef.current = requestAnimationFrame(runGameFrame);
      }
    } else {
      if (gameLoopRef.current) {
        cancelAnimationFrame(gameLoopRef.current);
        gameLoopRef.current = null;
      }
    }

    return () => {
      if (gameLoopRef.current) {
        cancelAnimationFrame(gameLoopRef.current);
        gameLoopRef.current = null;
      }
    };
  }, [gameState, settings]);

  // Adjust high-res scaling factors on canvas resize bounding
  const handleCanvasSetupRef = useCallback((element: HTMLCanvasElement | null) => {
    if (!element) return;
    canvasRef.current = element;

    // Rigid pixels dimension scaling for high-DPI screens sharpening
    const dpr = window.devicePixelRatio || 1;
    element.width = VIEWPORT_WIDTH * dpr;
    element.height = VIEWPORT_HEIGHT * dpr;

    element.style.width = `${VIEWPORT_WIDTH}px`;
    element.style.height = `${VIEWPORT_HEIGHT}px`;

    const ctx = element.getContext('2d');
    if (ctx) {
      ctx.scale(dpr, dpr);
    }
  }, []);

  return (
    <div className="min-h-screen w-full bg-[#050505] text-white font-mono flex flex-col relative overflow-hidden select-none">
      
      {/* Background grid indicators matching Clean Minimalism */}
      <div className="grid-bg absolute inset-0 pointer-events-none" />
      <div className="vignette absolute inset-0 pointer-events-none" />
      <div className="scanlines absolute inset-0 pointer-events-none" />

      {/* Subtle minimalist vector flares */}
      <div className="absolute top-0 right-0 w-[400px] h-[400px] bg-red-900/5 blur-[120px] -mr-48 -mt-48 rounded-full pointer-events-none" />
      <div className="absolute bottom-0 left-0 w-[300px] h-[300px] bg-white/[0.02] blur-[100px] -ml-32 -mb-32 rounded-full pointer-events-none" />

      {/* Clean Minimalism Flat Header Nav */}
      <header className="w-full border-b border-white/10 bg-[#050505]/45 backdrop-blur-md px-8 py-5 flex items-center justify-between z-10 select-none">
        <div className="flex items-center gap-3">
          <span className="text-xl font-bold uppercase tracking-[0.3em] text-white neon-text">
            SHADOW TAG
          </span>
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
          <span className="text-[9px] uppercase font-mono tracking-[0.15em] text-white/40 hidden sm:inline">
            TIMELINE ACTIVE
          </span>
        </div>

        {/* Global state widget actions */}
        <div className="flex items-center gap-4">
          <button
            onClick={() => {
              setSettings((prev) => ({ ...prev, audioOn: !prev.audioOn }));
              gameAudio.unlock();
            }}
            className="px-4 py-2 border border-white/10 hover:border-white/40 bg-zinc-950/20 text-white/70 hover:text-white transition-all cursor-pointer flex items-center gap-2 text-xs font-mono uppercase tracking-[0.2em] rounded-none"
            title="Toggle Synthesizer Atmosphere"
            id="audio-toggle"
          >
            {settings.audioOn ? <Volume2 size={13} className="text-emerald-400" /> : <VolumeX size={13} />}
            <span className="font-mono text-[10px] hidden sm:inline">{settings.audioOn ? "AUDIO: ON" : "AUDIO: OFF"}</span>
          </button>

          <button
            onClick={() => setShowInstructions((v) => !v)}
            className="px-4 py-2 border border-white/10 hover:border-white/40 bg-zinc-950/20 text-white/70 hover:text-white transition-all cursor-pointer flex items-center gap-2 text-xs font-mono uppercase tracking-[0.2em] rounded-none"
            id="info-toggle"
          >
            <Info size={13} />
            <span className="font-mono text-[10px] hidden sm:inline">TUTORIAL</span>
          </button>

          <button
            onClick={() => setShowSettings((v) => !v)}
            className="px-4 py-2 border border-white/10 hover:border-white/40 bg-zinc-950/20 text-white/70 hover:text-white transition-all cursor-pointer flex items-center gap-2 text-xs font-mono uppercase tracking-[0.2em] rounded-none"
            id="settings-toggle"
          >
            <Settings size={13} className={showSettings ? "text-rose-500 rotate-90" : "transition-transform"} />
            <span className="font-mono text-[10px] hidden sm:inline">MODULATORS</span>
          </button>
        </div>
      </header>

      {/* Main Sandbox Frame Structure */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-6 md:p-8 grid grid-cols-1 lg:grid-cols-4 gap-8 items-start relative z-10">
        
        {/* Play HUD Details & Game Frame (takes up 3 columns) */}
        <div className="lg:col-span-3 flex flex-col gap-6">
          
          {/* CRITICAL GAME HUD MODULE */}
          <div className="w-full grid grid-cols-2 md:grid-cols-4 gap-4 bg-zinc-950/40 border border-white/10 p-5 rounded-none backdrop-blur select-none">
            
            <div className="flex flex-col">
              <span className="text-[10px] uppercase font-mono text-white/40 tracking-[0.2em] flex items-center gap-1.5">
                <Clock size={11} /> SURVIVAL TIMER
              </span>
              <span className="text-2xl font-light text-white tracking-[0.1em] neon-text mt-1.5" id="hud-timer">
                {currentTimeText}
              </span>
            </div>

            <div className="flex flex-col">
              <span className="text-[10px] uppercase font-mono text-white/40 tracking-[0.2em] flex items-center gap-1.5">
                <History size={11} /> CEILING RECORD
              </span>
              <span className="text-2xl font-light text-white/80 tracking-[0.1em] neon-text mt-1.5">
                {highScoreText}
              </span>
            </div>

            <div className="flex flex-col">
              <span className="text-[10px] uppercase font-mono text-white/40 tracking-[0.2em] flex items-center gap-1.5">
                <ShieldAlert size={11} /> TEMPORAL GAP
              </span>
              <span className={`text-2xl font-mono tracking-[0.1em] mt-1.5 transition-colors duration-300 ${
                displayDelay <= 1.0 ? 'text-red-500 font-bold crimson-neon' : displayDelay <= 1.5 ? 'text-orange-400 font-medium' : 'text-white neon-text'
              }`}>
                {displayDelay.toFixed(2)}s
              </span>
            </div>

            <div className="flex flex-col">
              <span className="text-[10px] uppercase font-mono text-white/40 tracking-[0.2em] flex items-center gap-1.5">
                <Sparkles size={11} /> RECOVERED SHARDS
              </span>
              <span className="text-2xl font-light text-yellow-400 tracking-[0.1em] neon-text mt-1.5">
                {shardCount} <span className="text-[10px] text-white/30 font-normal tracking-[0.1em]">NODES</span>
              </span>
            </div>

          </div>

          {/* TIMELINE PROGRESS & SPEED DRIVE STATUS */}
          <div className="w-full grid grid-cols-1 md:grid-cols-2 gap-6 bg-zinc-950/40 border border-white/10 p-5 rounded-none backdrop-blur select-none">
            {/* Timeline sync progress up to 2:00 */}
            <div className="flex flex-col gap-2">
              <div className="flex justify-between items-center text-[10px] uppercase tracking-[0.2em] text-white/40 font-mono">
                <span className="flex items-center gap-1.5"><Clock size={11} className="text-emerald-400" /> TIMELINE STABILIZATION (SURVIVE 2 MINS)</span>
                <span className="text-emerald-400 font-bold leading-none">
                  {Math.min(100, Math.floor((totalPlayTimeRef.current / 120000) * 100))}%
                </span>
              </div>
              <div className="w-full h-2.5 bg-zinc-950/80 border border-white/10 p-0.5 rounded-none relative">
                <div 
                  className="bg-emerald-500 h-full transition-all duration-100 ease-out shadow-[0_0_8px_rgba(16,185,129,0.5)]"
                  style={{ width: `${Math.min(100, (totalPlayTimeRef.current / 120000) * 100)}%` }}
                />
              </div>
            </div>

            {/* Cognitive Sprint Drive meter */}
            <div className="flex flex-col gap-2">
              <div className="flex justify-between items-center text-[10px] uppercase tracking-[0.2em] text-white/40 font-mono">
                <span className="flex items-center gap-1.5"><Sliders size={11} className={dashEnergy < 30 ? "text-rose-500 animate-pulse" : "text-cyan-400"} /> SPRINT DRIVE [SHIFT BUTTON]</span>
                <span className={`font-bold leading-none ${dashEnergy < 30 ? 'text-rose-500 animate-pulse' : 'text-cyan-400'}`}>
                  {dashEnergy}%
                </span>
              </div>
              <div className="w-full h-2.5 bg-zinc-950/80 border border-white/10 p-0.5 rounded-none relative">
                <div 
                  className={`h-full transition-all duration-75 ease-out ${dashEnergy < 30 ? 'bg-rose-500 shadow-[0_0_8px_rgba(239,68,68,0.5)]' : 'bg-cyan-500 shadow-[0_0_8px_rgba(6,182,212,0.5)]'}`}
                  style={{ width: `${dashEnergy}%` }}
                />
              </div>
            </div>
          </div>

          {/* ACTIVE ARCADE VIEWPORT CANVAS CARD */}
          <div className="w-full aspect-[800/500] bg-black/40 rounded-none border border-white/10 relative overflow-hidden focus-within:ring-1 focus-within:ring-white/30 group">
            
            {/* Elegant Inner Border Frame */}
            <div className="absolute inset-0 border-[16px] border-white/5 pointer-events-none z-10" />

            {/* Simulation Node Badge */}
            <div className="absolute top-6 left-6 flex flex-col gap-1 z-10 select-none pointer-events-none text-left">
              <span className="text-[9px] text-white/20 uppercase tracking-[0.3em]">Simulation Node 07</span>
              <div className="w-24 h-[1px] bg-white/5" />
            </div>

            {/* Quick alert flash notifications */}
            <AnimatePresence>
              {alertText && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  className="absolute top-8 left-1/2 -translate-x-1/2 z-30 px-6 py-3 border border-white/10 font-mono text-[9px] font-bold tracking-[0.2em] uppercase bg-black text-white/90"
                >
                  <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500 mr-2 animate-ping" />
                  {alertText}
                </motion.div>
              )}
            </AnimatePresence>

            <canvas
              ref={handleCanvasSetupRef}
              className="block w-full h-full cursor-none transform-gpu transition-all"
              style={{
                boxShadow: 'inset 0 0 100px rgba(0,0,0,0.95)'
              }}
            />

            {/* SCREEN STATES PANEL OVERLAYS */}
            <AnimatePresence mode="wait">
              
              {/* 1. START OVERLAY */}
              {gameState === 'START' && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="absolute inset-0 bg-[#050505]/95 backdrop-blur-md flex flex-col items-center justify-center p-8 text-center select-none z-20"
                >
                  <div className="text-center mb-8">
                    <h2 className="text-5xl md:text-6xl font-light tracking-[0.4em] mb-4 text-white neon-text select-none uppercase">
                      SHADOW TAG
                    </h2>
                    <p className="text-white/40 text-[10px] tracking-[0.25em] uppercase italic">
                      Your past is gaining ground.
                    </p>
                  </div>

                  <button
                    onClick={initGame}
                    className="group relative mt-4 cursor-pointer outline-none"
                    id="start-button-main"
                  >
                    <div className="absolute -inset-4 bg-white/5 blur-xl rounded-full opacity-0 group-hover:opacity-100 transition-opacity"></div>
                    <div className="px-12 py-4 border border-white/20 hover:border-white/60 bg-black/40 text-white transition-all">
                      <span className="text-xs tracking-[0.5em] font-light uppercase">Click to Begin</span>
                    </div>
                  </button>

                  <div className="flex items-center gap-6 text-[9px] text-white/30 border-t border-white/10 pt-8 uppercase tracking-[0.2em] mt-12">
                    <span>⚡ WASD / ARROWS TO RUN</span>
                    <span>⌛ COLLECT SHARDS TO RECOVER TIME</span>
                  </div>
                </motion.div>
              )}

              {/* 2. PAUSED OVERLAY */}
              {gameState === 'PAUSED' && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="absolute inset-0 bg-black/90 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center z-20"
                >
                  <p className="text-white/40 text-[9px] tracking-[0.3em] uppercase mb-2">
                    CHRONO STASIS ENFORCED
                  </p>
                  <h3 className="text-2xl font-light tracking-[0.3em] text-white neon-text uppercase mb-8">
                    TIMELINE SUSPENDED
                  </h3>

                  <button
                    onClick={() => {
                      setGameState('PLAYING');
                      const elapsedPause = performance.now() - pauseInstanceStartTimeRef.current;
                      accumPausedTimeRef.current += elapsedPause;
                      gameAudio.startAmbientDrone();
                    }}
                    className="px-10 py-3.5 border border-white/20 hover:border-white/60 bg-transparent text-white font-mono text-xs tracking-[0.4em] uppercase transition-all cursor-pointer"
                    id="resume-btn"
                  >
                    RESUME DEPLOYMENT
                  </button>
                </motion.div>
              )}

              {/* 3. GAMEOVER OVERLAY */}
              {gameState === 'GAMEOVER' && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="absolute inset-0 bg-black/95 backdrop-blur-sm flex flex-col items-center justify-center p-8 text-center select-none z-20"
                >
                  <p className="text-rose-500 crimson-neon text-[10px] tracking-[0.4em] uppercase mb-2">
                    TIMELINE DESYNCHRONIZED
                  </p>
                  <h3 className="text-3xl md:text-4xl font-light tracking-[0.3em] text-white uppercase mb-8">
                    MORTAL COLLISION
                  </h3>

                  <div className="border border-white/10 p-5 rounded-none md:max-w-md w-full grid grid-cols-2 gap-6 mb-8 bg-black/40">
                    <div className="text-left border-r border-white/10 pr-6">
                      <p className="text-[9px] text-white/30 uppercase tracking-[0.25em] leading-none mb-2">TIME SURVIVED</p>
                      <h4 className="text-xl font-light text-white tracking-widest neon-text">{currentTimeText}</h4>
                    </div>
                    <div className="text-left pl-2">
                      <p className="text-[9px] text-white/30 uppercase tracking-[0.25em] leading-none mb-2">NODES SECURED</p>
                      <h4 className="text-xl font-light text-yellow-400 tracking-widest neon-text">{shardCount} SHARDS</h4>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-4 w-full max-w-sm">
                    <button
                      onClick={initGame}
                      className="flex-1 px-8 py-3.5 border border-white/20 hover:border-white/60 bg-transparent text-white font-mono text-[10px] tracking-[0.25em] uppercase transition-all cursor-pointer flex items-center justify-center gap-1.5"
                      id="retry-game-button"
                    >
                      <RotateCcw size={13} /> REINTEGRATE
                    </button>
                    <button
                      onClick={() => setGameState('START')}
                      className="flex-1 px-8 py-3.5 border border-white/10 hover:border-white/30 bg-transparent text-white/50 font-mono text-[10px] tracking-[0.25em] uppercase transition-all cursor-pointer"
                      id="home-game-button"
                    >
                      EXIT DEPLOYMENT
                    </button>
                  </div>
                </motion.div>
              )}

              {/* 4. VICTORY OVERLAY */}
              {gameState === 'VICTORY' && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="absolute inset-0 bg-[#050505]/98 backdrop-blur-md flex flex-col items-center justify-center p-8 text-center select-none z-20"
                >
                  <div className="mb-4">
                    <span className="text-emerald-400 font-mono text-[10px] tracking-[0.4em] uppercase mb-2 block animate-pulse">
                      ▲ CHRONOLOGICAL HARMONY REACHED ▲
                    </span>
                    <h3 className="text-3xl md:text-5xl font-light tracking-[0.3em] text-white uppercase neon-text mt-2 mb-6">
                      TIMELINE SYNCHRONIZED
                    </h3>
                  </div>

                  <p className="text-white/60 text-[11px] tracking-[0.12em] font-mono leading-relaxed max-w-md mb-8">
                    Your temporal shadow has been integrated. The collision protocol has been averted and the paradox is fully resolved.
                  </p>

                  <div className="border border-white/10 p-5 rounded-none md:max-w-md w-full grid grid-cols-2 gap-6 mb-8 bg-zinc-950/40">
                    <div className="text-left border-r border-white/10 pr-6">
                      <p className="text-[9px] text-white/30 uppercase tracking-[0.25em] leading-none mb-2">TARGET TIME</p>
                      <h4 className="text-xl font-light text-emerald-400 tracking-widest neon-text">02:00.00</h4>
                    </div>
                    <div className="text-left pl-2">
                       <p className="text-[9px] text-white/30 uppercase tracking-[0.25em] leading-none mb-2">NODES SECURED</p>
                      <h4 className="text-xl font-light text-yellow-400 tracking-widest neon-text">{shardCount} SHARDS</h4>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-4 w-full max-w-sm">
                    <button
                      onClick={initGame}
                      className="flex-1 px-8 py-3.5 border border-white/20 hover:border-white/60 bg-transparent text-white font-mono text-[10px] tracking-[0.25em] uppercase transition-all cursor-pointer flex items-center justify-center gap-1.5"
                      id="victory-retry-button"
                    >
                      <RotateCcw size={13} /> RESTART CORES
                    </button>
                    <button
                      onClick={() => setGameState('START')}
                      className="flex-1 px-8 py-3.5 border border-white/10 hover:border-white/30 bg-transparent text-white/50 font-mono text-[10px] tracking-[0.25em] uppercase transition-all cursor-pointer"
                      id="victory-home-button"
                    >
                      EXIT PLOT
                    </button>
                  </div>
                </motion.div>
              )}

            </AnimatePresence>

            {/* Ambient Screen Tint */}
            <div className="absolute inset-0 pointer-events-none rounded-none bg-gradient-to-b from-white/[0.01] via-transparent to-black/10" />

          </div>

          {/* Quick interactive shortcuts footer bar */}
          <div className="w-full flex justify-between items-center bg-transparent border-t border-b border-white/5 py-3.5 px-4 text-[9px] font-mono text-white/30 tracking-[0.15em] select-none rounded-none">
            <span className="flex items-center gap-2 uppercase">
              <span className="px-1.5 py-0.5 border border-white/10 text-white/80 rounded-none bg-white/5 font-mono">Space</span>
              PAUSE CHRONOMETRICS
            </span>
            <span className="hover:text-white/60 transition-colors cursor-help flex items-center gap-1">
              {currentTimeText !== '00:00.00' ? "SYSTEM ACTIVE" : "GRID STANDBY"}
            </span>
          </div>

        </div>

        {/* Modular Sidebar Controllers & Documentation Column (takes up 1 column) */}
        <div className="flex flex-col gap-6">
          
          {/* AESTHETIC LEGEND PANEL - Matches layout mockups precisely */}
          <div className="bg-zinc-950/40 border border-white/10 p-5 rounded-none backdrop-blur select-none">
            <h3 className="text-[10px] text-white/40 uppercase tracking-[0.25em] border-b border-white/10 pb-3 mb-4 flex items-center gap-2 font-mono font-medium">
              <Tv size={12} className="text-white/40" /> TIMELINE INDEX
            </h3>
            
            <ul className="space-y-3.5 font-mono text-[11px] text-white/60">
              <li className="flex items-center justify-between">
                <span className="flex items-center gap-2.5">
                  <span className="w-2.5 h-2.5 rounded-none border border-white bg-white/15 shadow-[0_0_8px_white]" />
                  PLAYER <span className="text-white/30">(Core)</span>
                </span>
                <span className="text-[9px] text-white/30 select-all">D=26px</span>
              </li>
              <li className="flex items-center justify-between">
                <span className="flex items-center gap-2.5">
                  <span className="w-2.5 h-2.5 rounded-none border border-red-500 bg-red-950/20 shadow-[0_0_8px_#ef4444]" />
                  SHADOW <span className="text-rose-500 font-bold">({displayDelay.toFixed(1)}s Delay)</span>
                </span>
                <span className="text-[9px] text-rose-500 uppercase tracking-[0.1em]">Target</span>
              </li>
              <li className="flex items-center justify-between">
                <span className="flex items-center gap-2.5">
                  <span className="w-4 h-1 bg-red-600/[0.88] shadow-[0_0_6px_rgba(220,38,38,0.7)]" />
                  HAZARD PATH <span className="text-white/30">(Chronology)</span>
                </span>
                <span className="text-[9px] text-rose-400 font-bold uppercase tracking-[0.1em]">Danger</span>
              </li>
              <li className="flex items-center justify-between">
                <span className="flex items-center gap-2.5">
                  <span className="w-2.5 h-2.5 rotate-45 border border-yellow-400 bg-yellow-400/20 shadow-[0_0_8px_#facc15]" />
                  TEMPORAL SHARD
                </span>
                <span className="text-[9px] text-yellow-500 font-bold tracking-[0.05em]">+0.15s</span>
              </li>
            </ul>
          </div>

          {/* TEMPORAL MODULATORS PANEL - Sandbox Controllers */}
          <div className="bg-zinc-950/40 border border-white/10 p-5 rounded-none backdrop-blur relative">
            
            <h3 className="text-[10px] text-white/40 uppercase tracking-[0.25em] border-b border-white/10 pb-3 mb-4 flex items-center justify-between font-mono font-medium">
              <span className="flex items-center gap-2">
                <Sliders size={12} className="text-white/40" /> TEMPORAL MODULATORS
              </span>
              {gameState !== 'START' && (
                <span className="text-[8px] text-white/20 tracking-wider">LOCKED IN-RUN</span>
              )}
            </h3>

            {/* Modifier parameters block */}
            <div className="space-y-4">
              
              {/* Parameter 1: Base Delay */}
              <div className="flex flex-col gap-1.5 text-left">
                <div className="flex justify-between items-center text-[11px] font-mono">
                  <span className="text-white/40 uppercase tracking-wider">Start Delay Lag</span>
                  <span className="text-white font-bold">{settings.baseDelay.toFixed(1)}s</span>
                </div>
                <input
                  type="range"
                  min="1.2"
                  max="3.0"
                  step="0.1"
                  value={settings.baseDelay}
                  disabled={gameState !== 'START'}
                  onChange={(e) => setSettings((s) => ({ ...s, baseDelay: parseFloat(e.target.value) }))}
                  className="w-full h-[2px] bg-white/15 rounded-none appearance-none cursor-pointer disabled:opacity-40 accent-white"
                />
                <span className="text-[9px] text-white/30 font-mono leading-normal">
                  Lag intervals separating player coordinates from the shadow's avatar.
                </span>
              </div>

              {/* Parameter 2: Hard Floor limit */}
              <div className="flex flex-col gap-1.5 text-left">
                <div className="flex justify-between items-center text-[11px] font-mono">
                  <span className="text-white/40 uppercase tracking-wider">Minimum Delay Cap</span>
                  <span className="text-white font-bold">{settings.minDelay.toFixed(1)}s</span>
                </div>
                <input
                  type="range"
                  min="0.5"
                  max="1.2"
                  step="0.1"
                  value={settings.minDelay}
                  disabled={gameState !== 'START'}
                  onChange={(e) => setSettings((s) => ({ ...s, minDelay: parseFloat(e.target.value) }))}
                  className="w-full h-[2px] bg-white/15 rounded-none appearance-none cursor-pointer disabled:opacity-40 accent-white"
                />
                <span className="text-[9px] text-white/30 font-mono leading-normal">
                  The maximum difficulty surge delay compression ceiling.
                </span>
              </div>

              {/* Parameter 3: Speed limit */}
              <div className="flex flex-col gap-1.5 text-left">
                <div className="flex justify-between items-center text-[11px] font-mono">
                  <span className="text-white/40 uppercase tracking-wider">Movement Momentum</span>
                  <span className="text-white font-bold">{settings.maxPlayerSpeed.toFixed(1)} px</span>
                </div>
                <input
                  type="range"
                  min="3.0"
                  max="7.0"
                  step="0.2"
                  value={settings.maxPlayerSpeed}
                  disabled={gameState !== 'START'}
                  onChange={(e) => setSettings((s) => ({ ...s, maxPlayerSpeed: parseFloat(e.target.value) }))}
                  className="w-full h-[2px] bg-white/15 rounded-none appearance-none cursor-pointer disabled:opacity-40 accent-white"
                />
                <span className="text-[9px] text-white/30 font-mono leading-normal">
                  Player maximum velocity threshold bounds.
                </span>
              </div>

              {/* Toggle Isometric display */}
              <div className="flex items-center justify-between pt-3.5 border-t border-white/10">
                <span className="text-[10px] font-mono text-white/40 uppercase tracking-[0.1em]">Grid Geometry</span>
                <button
                  onClick={() => setSettings((s) => ({ ...s, isometricView: !s.isometricView }))}
                  className="px-3 py-1.5 border border-white/10 hover:border-white/30 bg-zinc-950/20 text-[10px] font-mono tracking-wider text-white/70 cursor-pointer flex items-center gap-1 rounded-none uppercase"
                >
                  <LayoutGrid size={11} className={settings.isometricView ? "text-rose-400" : "text-white/40"} />
                  {settings.isometricView ? "Angled" : "Rect"}
                </button>
              </div>

            </div>

          </div>

          {/* INSTRUCTIONS POPULAR WIDGET */}
          <div className="bg-zinc-950/40 border border-white/10 p-5 rounded-none backdrop-blur relative">
            <h3 className="text-[10px] text-white/40 uppercase tracking-[0.25em] border-b border-white/10 pb-3 mb-3 flex items-center gap-2 font-mono font-medium">
              <HelpCircle size={12} className="text-white/40" /> OPERATIONS MANUAL
            </h3>
            
            <div className="font-mono text-[11px] leading-relaxed text-white/50 space-y-2 text-left">
              <p>
                <strong className="text-white/80">1. THE MEMORY PRINCIPLE:</strong> Your clone reads coordinates in strict chronological alignment, mirroring your exact footprints.
              </p>
              <p>
                <strong className="text-white/80">2. TEMP CEILING SURGE:</strong> Every 15 seconds, the timeline collapses. The delay gap compresses by 0.2s, drawing the shadow closer.
              </p>
              <p>
                <strong className="text-white/80">3. COLLECT SHARDS:</strong> Collect yellow spinning diamond nodes. These expand your temporal gap back up (+0.15s).
              </p>
              <p>
                <strong className="text-white/80">4. COGNITIVE SPRINT [SHIFT]:</strong> Hold <strong className="text-cyan-400">SHIFT</strong> to get a +60% velocity burst with special path trailing! Uses Sprint Drive energy that automatically recharges.
              </p>
            </div>
          </div>

        </div>

      </main>

      {/* OVERLAY EXPLANATORY INSTRUCTIONS MODAL */}
      <AnimatePresence>
        {showInstructions && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-[#050505]/95 backdrop-blur-md flex items-center justify-center p-4 z-50 select-none"
          >
            <motion.div
              initial={{ scale: 0.95, y: 15 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.95, y: 15 }}
              className="bg-[#0a0a0a] border border-white/10 rounded-none w-full max-w-lg p-8 relative overflow-hidden"
            >
              
              <div className="absolute top-0 right-0 w-[150px] h-[150px] bg-white/[0.01] blur-[50px] pointer-events-none" />

              <h4 className="text-lg font-light uppercase tracking-[0.3em] text-white neon-text flex items-center gap-2 mb-6">
                <HelpCircle className="text-white/70" /> TIMELINE SURVIVAL SCHEMA
              </h4>

              <div className="space-y-4 font-mono text-[11px] text-white/50 leading-relaxed max-h-[380px] overflow-y-auto pr-2 text-left">
                <div className="p-4 bg-emerald-950/20 border border-emerald-500/20 rounded-none space-y-1.5">
                  <h5 className="text-emerald-400 font-medium uppercase tracking-[0.2em] text-xs">Primary Objective: Survive 2 Mins</h5>
                  <p>Hold out in the containment deck for exactly <strong className="text-white">02:00.00 (2 minutes)</strong>. Achieve chronological alignment and stabilize the cosmic timeline. If the shadow tags you or you collide with your trailing footprints, the timeline desynchronizes!</p>
                </div>

                <div className="p-4 bg-white/[0.02] border border-white/5 rounded-none space-y-1.5">
                  <h5 className="text-white font-medium uppercase tracking-[0.2em] text-xs">Smooth Control Physics</h5>
                  <p>Hold <strong className="text-white/80">W,A,S,D</strong> or <strong className="text-white/80">Arrow keys</strong> to navigate coordinates. Character physics introduces glide inertia: releasing keys slides smoothly. Leverage momentum to dodge tight corners!</p>
                </div>

                <div className="p-4 bg-cyan-950/25 border border-cyan-500/20 rounded-none space-y-1.5">
                  <h5 className="text-cyan-400 font-medium uppercase tracking-[0.2em] text-xs">Cognitive Sprint [SHIFT Key]</h5>
                  <p>When the shadow closes in, press or hold the <strong className="text-white">SHIFT button</strong> to execute an emergency run drive. This increases your acceleration and boosts your speed by 60% with instant glowing trailing stars! Sprints consume energy which recharges when you released the key.</p>
                </div>

                <div className="p-4 bg-white/[0.02] border border-white/5 rounded-none space-y-1.5">
                  <h5 className="text-white font-medium uppercase tracking-[0.2em] text-xs">Ribbon Hazard Collision</h5>
                  <p>The bright glowing <strong className="text-white/80">Crimson Ribbon</strong> represents your active, unconsumed line path. The shadow follows this exact path. Cross your own trailing lines at your peril: if you linger, the shadow will capture you.</p>
                </div>

                <div className="p-4 bg-white/[0.02] border border-white/5 rounded-none space-y-1.5">
                  <h5 className="text-white font-medium uppercase tracking-[0.2em] text-xs">Dynamic Sandbox Settings</h5>
                  <p>When the game is at standby, you can custom-test structural variables. Tune and toggle speed velocities, initial delay coefficients, floor caps, and visual grids on the fly!</p>
                </div>
              </div>

              <div className="mt-8 flex justify-end">
                <button
                  onClick={() => setShowInstructions(false)}
                  className="py-3 px-8 border border-white/20 hover:border-white/60 bg-transparent text-white font-mono text-xs tracking-[0.4em] uppercase cursor-pointer outline-none active:scale-95 transition-all rounded-none"
                  id="close-instructions"
                >
                  ACKNOWLEDGE INSTRUCTIONS
                </button>
              </div>

            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* FOOTER METADATA CODES */}
      <footer className="w-full text-center py-6 border-t border-white/10 text-[9px] font-mono text-white/20 tracking-[0.3em] mt-auto select-none">
        <span>DEEP_FIELD_PROTO // SHADOW TAG v1.2.0 // SECURED CHRONOLOGY INFRASTRUCTURE</span>
      </footer>

    </div>
  );
}
