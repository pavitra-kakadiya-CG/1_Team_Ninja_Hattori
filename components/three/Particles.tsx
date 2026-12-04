'use client';

import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

export interface ParticlesProps {
  /** Number of background dust/star particles to render (default: 260). */
  count?: number;
  /** Particle colour (default: soft cool slate). */
  color?: string;
}

/**
 * Deterministic pseudo-random helper (0 to 1) so particle positions are stable across renders.
 */
function seededUnit(index: number, seed: number): number {
  const value = Math.sin(index * 17.13 + seed * 91.7) * 43758.5453;
  return value - Math.floor(value);
}

/**
 * Lightweight background particle field rendered in a single GPU draw call.
 *
 * Instead of creating hundreds of separate Mesh objects, all positions live inside
 * one Float32Array buffer attached to a single <points> primitive, and animation
 * rotates the whole point cloud gently in `useFrame` with near-zero CPU cost.
 */
export function Particles({ count = 260, color = '#94a3b8' }: ParticlesProps) {
  const pointsRef = useRef<THREE.Points | null>(null);

  // Build one flat [x, y, z, x, y, z, ...] coordinate buffer for all particles.
  const positions = useMemo(() => {
    const buffer = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      // Spread particles behind and around the main orbs for subtle depth
      buffer[i3] = (seededUnit(i, 1) - 0.5) * 20;
      buffer[i3 + 1] = (seededUnit(i, 2) - 0.5) * 12;
      buffer[i3 + 2] = -1.5 - seededUnit(i, 3) * 10;
    }

    return buffer;
  }, [count]);

  // Slowly drift the entire particle cloud as one unit (no per-vertex CPU loop per frame).
  useFrame((state, delta) => {
    const points = pointsRef.current;
    if (!points) return;

    const dt = Math.min(delta, 0.1);
    points.rotation.y += dt * 0.02;
    points.rotation.x = Math.sin(state.clock.elapsedTime * 0.08) * 0.04;
  });

  return (
    <points ref={pointsRef} frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <pointsMaterial
        color={color}
        size={0.045}
        sizeAttenuation
        transparent
        opacity={0.45}
        depthWrite={false}
      />
    </points>
  );
}

export default Particles;
