'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { Level } from '../../lib/types';

export interface OrbsProps {
  /** Normalized scroll progress from 0 (top of page) to 1 (bottom of page). */
  scrollProgress?: number;
}

interface OrbConfig {
  /** Triage level: 1 = Critical (red), 2 = Urgent (orange), 3 = Semi-urgent (yellow), 4 = Mild (green) */
  level: Level;
  /** Resting 3D position in world units */
  basePosition: [number, number, number];
  /** Sphere radius */
  radius: number;
  /** Speed multiplier for gentle vertical/horizontal drift */
  floatSpeed: number;
  /** Distance the orb drifts from its resting spot */
  floatAmplitude: number;
  /** Starting phase angle so all orbs do not bob in unison */
  phase: number;
  /** Whether this orb is the featured Level 1 orb that surges forward at scroll > 0.8 */
  isHero: boolean;
}

/**
 * Fixed colour palette matching the app's triage levels:
 * L1 red, L2 orange, L3 yellow, L4 green.
 */
const LEVEL_ORB_COLORS: Record<Level, { color: string; emissive: string }> = {
  1: { color: '#ef4444', emissive: '#dc2626' },
  2: { color: '#f97316', emissive: '#ea580c' },
  3: { color: '#eab308', emissive: '#ca8a04' },
  4: { color: '#22c55e', emissive: '#16a34a' },
};

const ORB_COUNT = 40;

/**
 * Deterministic pseudo-random helper (0 to 1) based on index and seed.
 * Avoids Math.random() during render so SSR/client outputs stay identical.
 */
function seededUnit(index: number, seed: number): number {
  const value = Math.sin(index * 12.9898 + seed * 78.233) * 43758.5453;
  return value - Math.floor(value);
}

/**
 * Assigns a realistic triage distribution across the 40 orbs:
 * ~15% L1 (Critical), ~25% L2 (Urgent), ~30% L3 (Semi-urgent), ~30% L4 (Mild).
 * Index 0 is always the featured Level 1 red orb.
 */
function pickOrbLevel(index: number): Level {
  if (index === 0) return 1;
  const roll = index % 20;
  if (roll < 3) return 1;
  if (roll < 8) return 2;
  if (roll < 14) return 3;
  return 4;
}

/**
 * Smoothstep easing from 0 to 1 so transitions start and end gently.
 */
function smoothstep(t: number): number {
  const clamped = THREE.MathUtils.clamp(t, 0, 1);
  return clamped * clamped * (3 - 2 * clamped);
}

/**
 * Renders 40 glowing, slowly floating spheres coloured by triage urgency level.
 * Uses a single shared SphereGeometry across all meshes for low GPU memory usage
 * and drives all motion/glow purely inside `useFrame` without React re-renders.
 */
export function Orbs({ scrollProgress = 0 }: OrbsProps) {
  const meshRefs = useRef<(THREE.Mesh | null)[]>([]);
  const materialRefs = useRef<(THREE.MeshStandardMaterial | null)[]>([]);

  // Share one low-poly unit sphere geometry across all 40 meshes (1 geometry buffer in GPU memory).
  const sharedGeometry = useMemo(() => new THREE.SphereGeometry(1, 24, 24), []);

  useEffect(() => {
    return () => {
      sharedGeometry.dispose();
    };
  }, [sharedGeometry]);

  // Precompute static resting positions and motion parameters once.
  const orbs = useMemo<OrbConfig[]>(() => {
    return Array.from({ length: ORB_COUNT }, (_, i) => {
      const isHero = i === 0;
      const level = pickOrbLevel(i);

      // Spread orbs across a wide 3D volume; keep the hero orb slightly off-center initially
      // so its forward move at scroll > 0.8 feels intentional and dramatic.
      const x = isHero ? -0.8 : (seededUnit(i, 1) - 0.5) * 11;
      const y = isHero ? 0.35 : (seededUnit(i, 2) - 0.5) * 6.5;
      const z = isHero ? -0.4 : -0.5 - seededUnit(i, 3) * 5.0;

      return {
        level,
        basePosition: [x, y, z],
        radius: isHero ? 0.34 : 0.14 + seededUnit(i, 4) * 0.22,
        floatSpeed: 0.35 + seededUnit(i, 5) * 0.45,
        floatAmplitude: 0.14 + seededUnit(i, 6) * 0.24,
        phase: seededUnit(i, 7) * Math.PI * 2,
        isHero,
      };
    });
  }, []);

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    const progress = THREE.MathUtils.clamp(scrollProgress, 0, 1);

    // Ramp from 0 to 1 as scrollProgress moves from 0.8 to 1.0
    const heroFocus = smoothstep((progress - 0.8) / 0.2);

    // Prevent large jumps if the browser tab was inactive
    const dt = Math.min(delta, 0.1);

    for (let i = 0; i < orbs.length; i++) {
      const mesh = meshRefs.current[i];
      const mat = materialRefs.current[i];
      if (!mesh || !mat) continue;

      const orb = orbs[i];

      // Gentle 3D floating motion using sine/cosine waves at different phases
      const floatY = Math.sin(t * orb.floatSpeed + orb.phase) * orb.floatAmplitude;
      const floatX =
        Math.cos(t * orb.floatSpeed * 0.75 + orb.phase) * (orb.floatAmplitude * 0.6);

      if (orb.isHero) {
        // Near the end of scroll (> 0.8), move the featured red orb forward toward the camera
        // and bring it near center so it commands attention.
        const targetX = THREE.MathUtils.lerp(orb.basePosition[0] + floatX, 0, heroFocus);
        const targetY = THREE.MathUtils.lerp(
          orb.basePosition[1] + floatY,
          floatY * 0.35,
          heroFocus,
        );
        const targetZ = THREE.MathUtils.lerp(orb.basePosition[2], 2.4, heroFocus);

        mesh.position.x = THREE.MathUtils.damp(mesh.position.x, targetX, 5, dt);
        mesh.position.y = THREE.MathUtils.damp(mesh.position.y, targetY, 5, dt);
        mesh.position.z = THREE.MathUtils.damp(mesh.position.z, targetZ, 5, dt);

        // Grow slightly and pulse brighter when highlighted
        const pulse = heroFocus > 0 ? Math.sin(t * 3.5) * 0.35 * heroFocus : 0;
        const targetScale = orb.radius * (1 + heroFocus * 0.45);
        const nextScale = THREE.MathUtils.damp(mesh.scale.x, targetScale, 5, dt);
        mesh.scale.setScalar(nextScale);

        const targetEmissive = 1.05 + heroFocus * 2.25 + pulse;
        mat.emissiveIntensity = THREE.MathUtils.damp(
          mat.emissiveIntensity,
          targetEmissive,
          6,
          dt,
        );
      } else {
        // Subtle parallax shift as user scrolls, while staying in the background
        const scrollDriftZ = -progress * 0.8;
        const targetX = orb.basePosition[0] + floatX;
        const targetY = orb.basePosition[1] + floatY + progress * 0.3;
        const targetZ = orb.basePosition[2] + scrollDriftZ;

        mesh.position.x = THREE.MathUtils.damp(mesh.position.x, targetX, 4, dt);
        mesh.position.y = THREE.MathUtils.damp(mesh.position.y, targetY, 4, dt);
        mesh.position.z = THREE.MathUtils.damp(mesh.position.z, targetZ, 4, dt);

        // Softly dim background orbs slightly during the hero climax so the red orb stands out
        const baseGlow = orb.level === 1 ? 0.95 : 0.75;
        const targetEmissive = THREE.MathUtils.lerp(baseGlow, baseGlow * 0.55, heroFocus);
        mat.emissiveIntensity = THREE.MathUtils.damp(
          mat.emissiveIntensity,
          targetEmissive,
          4,
          dt,
        );
      }
    }
  });

  return (
    <group>
      {orbs.map((orb, index) => {
        const palette = LEVEL_ORB_COLORS[orb.level];
        return (
          <mesh
            key={index}
            ref={(el) => {
              meshRefs.current[index] = el;
            }}
            geometry={sharedGeometry}
            position={orb.basePosition}
            scale={orb.radius}
          >
            <meshStandardMaterial
              ref={(el) => {
                materialRefs.current[index] = el;
              }}
              color={palette.color}
              emissive={palette.emissive}
              emissiveIntensity={orb.isHero ? 1.05 : 0.8}
              roughness={0.25}
              metalness={0.1}
              toneMapped={false}
            />
          </mesh>
        );
      })}
    </group>
  );
}

export default Orbs;
