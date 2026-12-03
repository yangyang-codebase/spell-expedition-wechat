import { ObjectPool, SeededRng } from "../../core/engine";
import type { WorldSpriteId } from "./SpriteCache";

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  alpha: number;
  gravity: number;
  drag: number;
  sprite: WorldSpriteId;
  ambient: boolean;
}

export interface ParticleBurst {
  readonly sprite: WorldSpriteId;
  readonly count: number;
  readonly speed: readonly [number, number];
  readonly life: readonly [number, number];
  readonly size: readonly [number, number];
  readonly alpha?: number;
  /** World px/s² added to vertical velocity; negative values rise like embers. */
  readonly gravity?: number;
  /** Fraction of velocity kept per second. */
  readonly drag?: number;
  /** Radius around the origin where particles may start. */
  readonly spawnRadius?: number;
}

export interface ParticleView {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

const PARTICLE_SEED = 0x5eed;
const AMBIENT_TARGET_SHARE = 0.12;
const AMBIENT_MAX = 26;

/**
 * Renderer-only particles in world coordinates. The total live count never exceeds the
 * quality budget; bursts that would exceed it are trimmed.
 */
export class ParticleField {
  private readonly pool = new ObjectPool<Particle>(createParticle, { initialCapacity: 64 });
  private readonly active: Particle[] = [];
  private readonly random = new SeededRng(PARTICLE_SEED);
  private budget = 0;
  private ambientEnabled = false;
  private ambientCount = 0;

  get count(): number {
    return this.active.length;
  }

  get maximum(): number {
    return this.budget;
  }

  configure(budget: number, ambient: boolean): void {
    this.budget = Math.max(0, Math.floor(budget));
    this.ambientEnabled = ambient;
    while (this.active.length > this.budget) this.removeAt(this.active.length - 1);
  }

  emit(x: number, y: number, burst: ParticleBurst): void {
    const room = this.budget - this.active.length;
    const count = Math.min(room, burst.count);
    for (let index = 0; index < count; index += 1) {
      const angle = this.random.nextFloat() * Math.PI * 2;
      const speed = between(this.random, burst.speed);
      const offset = (burst.spawnRadius ?? 0) * Math.sqrt(this.random.nextFloat());
      const particle = this.pool.acquire();
      particle.x = x + Math.cos(angle) * offset;
      particle.y = y + Math.sin(angle) * offset;
      particle.vx = Math.cos(angle) * speed;
      particle.vy = Math.sin(angle) * speed;
      particle.maxLife = between(this.random, burst.life);
      particle.life = particle.maxLife;
      particle.size = between(this.random, burst.size);
      particle.alpha = burst.alpha ?? 1;
      particle.gravity = burst.gravity ?? 0;
      particle.drag = burst.drag ?? 0.2;
      particle.sprite = burst.sprite;
      particle.ambient = false;
      this.active.push(particle);
    }
  }

  /** Advances particles and tops up the slow ambient embers drifting through the view. */
  update(deltaSeconds: number, view: ParticleView): void {
    for (let index = this.active.length - 1; index >= 0; index -= 1) {
      const particle = this.active[index]!;
      particle.life -= deltaSeconds;
      if (particle.life <= 0) {
        this.removeAt(index);
        continue;
      }
      const keep = Math.pow(particle.drag, deltaSeconds);
      particle.vx *= keep;
      particle.vy = particle.vy * keep + particle.gravity * deltaSeconds;
      particle.x += particle.vx * deltaSeconds;
      particle.y += particle.vy * deltaSeconds;
    }
    if (!this.ambientEnabled || deltaSeconds <= 0) return;
    const target = Math.min(AMBIENT_MAX, Math.floor(this.budget * AMBIENT_TARGET_SHARE));
    while (this.ambientCount < target && this.active.length < this.budget) {
      const particle = this.pool.acquire();
      particle.x = view.left + this.random.nextFloat() * (view.right - view.left);
      particle.y = view.top + this.random.nextFloat() * (view.bottom - view.top);
      particle.vx = (this.random.nextFloat() - 0.5) * 8;
      particle.vy = -6 - this.random.nextFloat() * 10;
      particle.maxLife = 3 + this.random.nextFloat() * 4;
      particle.life = particle.maxLife;
      particle.size = 3 + this.random.nextFloat() * 4;
      particle.alpha = 0.45;
      particle.gravity = 0;
      particle.drag = 0.9;
      particle.sprite = this.random.nextFloat() < 0.7 ? "spark-ember" : "spark-ash";
      particle.ambient = true;
      this.active.push(particle);
      this.ambientCount += 1;
    }
  }

  draw(
    context: CanvasRenderingContext2D,
    getSprite: (id: WorldSpriteId) => CanvasImageSource,
    offsetX: number,
    offsetY: number,
    view: ParticleView,
  ): void {
    if (this.active.length === 0) return;
    const previousAlpha = context.globalAlpha;
    for (const particle of this.active) {
      if (particle.x < view.left || particle.x > view.right || particle.y < view.top || particle.y > view.bottom) continue;
      const lifeRatio = particle.life / particle.maxLife;
      // Ambient embers fade in and out; burst particles fade out.
      const fade = particle.ambient ? Math.sin(Math.PI * lifeRatio) : lifeRatio;
      context.globalAlpha = particle.alpha * fade;
      const size = particle.size * (particle.ambient ? 1 : 0.5 + lifeRatio * 0.5);
      context.drawImage(
        getSprite(particle.sprite),
        particle.x + offsetX - size / 2,
        particle.y + offsetY - size / 2,
        size,
        size,
      );
    }
    context.globalAlpha = previousAlpha;
  }

  reset(): void {
    while (this.active.length > 0) this.removeAt(this.active.length - 1);
    this.ambientCount = 0;
  }

  private removeAt(index: number): void {
    const particle = this.active[index]!;
    if (particle.ambient) this.ambientCount -= 1;
    this.active[index] = this.active[this.active.length - 1]!;
    this.active.pop();
    this.pool.release(particle);
  }
}

function between(random: SeededRng, range: readonly [number, number]): number {
  return range[0] + random.nextFloat() * (range[1] - range[0]);
}

function createParticle(): Particle {
  return {
    x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1, size: 1, alpha: 1,
    gravity: 0, drag: 0.2, sprite: "spark-ember", ambient: false,
  };
}
