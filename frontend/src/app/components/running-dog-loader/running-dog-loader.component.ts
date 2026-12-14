import { Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-running-dog-loader',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="dog-loader-overlay" role="status" aria-live="polite" [attr.aria-label]="message">
      <div class="dog-loader-card">
        <div class="dog-track">
          <div class="paw-trail" aria-hidden="true">
            <span class="paw p1">🐾</span>
            <span class="paw p2">🐾</span>
            <span class="paw p3">🐾</span>
          </div>

          <!-- Animation 1: Dog running behind a bone -->
          <svg
            *ngIf="variant === 'dog'"
            class="running-pet-svg"
            viewBox="0 0 175 72"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
          >
            <!-- Ground shadow -->
            <ellipse class="pet-shadow" cx="62" cy="64" rx="28" ry="4" fill="#155C3B" fill-opacity="0.14" />
            <!-- Dog body group -->
            <g class="pet-body">
              <!-- Tail -->
              <path class="dog-tail" d="M30 34 C20 26, 16 18, 22 14" stroke="#C97A3D" stroke-width="5" stroke-linecap="round" />
              <!-- Back leg 1 -->
              <path class="leg leg-back-a" d="M38 44 L31 58 L36 60" stroke="#A65E28" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round" />
              <!-- Back leg 2 -->
              <path class="leg leg-back-b" d="M43 44 L48 58 L53 59" stroke="#C97A3D" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round" />
              <!-- Front leg 1 -->
              <path class="leg leg-front-a" d="M72 44 L66 58 L71 60" stroke="#A65E28" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round" />
              <!-- Front leg 2 -->
              <path class="leg leg-front-b" d="M77 44 L85 57 L90 57" stroke="#C97A3D" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round" />
              <!-- Torso -->
              <rect x="30" y="28" width="50" height="20" rx="10" fill="#D98A48" />
              <!-- Collar -->
              <rect x="72" y="27" width="6" height="16" rx="3" fill="#248B58" />
              <!-- Head -->
              <circle cx="84" cy="24" r="12" fill="#D98A48" />
              <!-- Snout -->
              <rect x="89" y="22" width="12" height="9" rx="4.5" fill="#EBB078" />
              <!-- Nose -->
              <circle cx="99" cy="24.5" r="2.3" fill="#1E293B" />
              <!-- Ear -->
              <path class="dog-ear" d="M78 18 C73 20, 71 29, 76 31 C80 32, 82 24, 81 19 Z" fill="#A65E28" />
              <!-- Eye -->
              <circle cx="88" cy="21" r="1.8" fill="#1E293B" />
            </g>

            <!-- Bone in front of the dog -->
            <ellipse class="target-shadow" cx="140" cy="64" rx="13" ry="2.8" fill="#155C3B" fill-opacity="0.12" />
            <g class="bone-chase">
              <circle cx="127" cy="29" r="4.2" fill="#FFFDF7" stroke="#94A3B8" stroke-width="1.4" />
              <circle cx="127" cy="36" r="4.2" fill="#FFFDF7" stroke="#94A3B8" stroke-width="1.4" />
              <circle cx="153" cy="29" r="4.2" fill="#FFFDF7" stroke="#94A3B8" stroke-width="1.4" />
              <circle cx="153" cy="36" r="4.2" fill="#FFFDF7" stroke="#94A3B8" stroke-width="1.4" />
              <rect x="128" y="29.5" width="24" height="6" rx="2" fill="#FFFDF7" />
              <line x1="129.5" y1="29.5" x2="150.5" y2="29.5" stroke="#94A3B8" stroke-width="1.4" />
              <line x1="129.5" y1="35.5" x2="150.5" y2="35.5" stroke="#94A3B8" stroke-width="1.4" />
            </g>
          </svg>

          <!-- Animation 2: Cat running behind a mouse -->
          <svg
            *ngIf="variant === 'cat'"
            class="running-pet-svg"
            viewBox="0 0 175 72"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
          >
            <ellipse class="pet-shadow" cx="62" cy="64" rx="26" ry="4" fill="#155C3B" fill-opacity="0.14" />
            <g class="pet-body">
              <!-- Cat swishing tail -->
              <path class="cat-tail" d="M31 35 C17 29, 14 14, 24 11 C28 10, 30 14, 27 17" stroke="#64748B" stroke-width="4.5" stroke-linecap="round" />
              <!-- Cat legs -->
              <path class="leg leg-back-a" d="M39 44 L31 58 L36 60" stroke="#475569" stroke-width="4.8" stroke-linecap="round" stroke-linejoin="round" />
              <path class="leg leg-back-b" d="M44 44 L50 58 L55 59" stroke="#64748B" stroke-width="4.8" stroke-linecap="round" stroke-linejoin="round" />
              <path class="leg leg-front-a" d="M72 44 L66 58 L71 60" stroke="#475569" stroke-width="4.8" stroke-linecap="round" stroke-linejoin="round" />
              <path class="leg leg-front-b" d="M77 44 L85 57 L90 57" stroke="#64748B" stroke-width="4.8" stroke-linecap="round" stroke-linejoin="round" />
              <!-- Cat torso -->
              <rect x="31" y="30" width="48" height="17" rx="8.5" fill="#64748B" />
              <!-- Subtle tabby stripes -->
              <path d="M45 31 V37 M53 31 V38 M61 31 V37" stroke="#475569" stroke-width="2.4" stroke-linecap="round" />
              <!-- Collar -->
              <rect x="72" y="29" width="5.5" height="15" rx="2.75" fill="#248B58" />
              <!-- Pointy cat ears -->
              <path d="M75 18 L79 7 L86 15 Z" fill="#475569" />
              <path d="M84 15 L91 7 L94 18 Z" fill="#64748B" />
              <path d="M86 14 L90.5 9.5 L92.5 16 Z" fill="#FDA4AF" />
              <!-- Cat head -->
              <circle cx="85" cy="24" r="11" fill="#64748B" />
              <!-- Muzzle -->
              <ellipse cx="92" cy="26.5" rx="5.5" ry="4" fill="#E2E8F0" />
              <!-- Pink nose -->
              <polygon points="95,24.5 98,24.5 96.5,26.8" fill="#F43F5E" />
              <!-- Eye -->
              <circle cx="89" cy="21" r="1.8" fill="#0F172A" />
              <!-- Whiskers -->
              <path d="M92 26 L101 24.5 M92 27.5 L101 28.5" stroke="#475569" stroke-width="1" stroke-linecap="round" />
            </g>

            <!-- Mouse scurrying in front of the cat -->
            <ellipse class="target-shadow" cx="143" cy="64" rx="13" ry="2.8" fill="#155C3B" fill-opacity="0.12" />
            <g class="mouse-chase">
              <!-- Mouse tail -->
              <path class="mouse-tail" d="M130 53 C122 50, 118 57, 111 53" stroke="#94A3B8" stroke-width="2.2" stroke-linecap="round" />
              <!-- Mouse body -->
              <ellipse cx="143" cy="51" rx="13" ry="7.5" fill="#CBD5E1" stroke="#64748B" stroke-width="1.3" />
              <!-- Mouse ear -->
              <circle cx="147" cy="43.5" r="4.2" fill="#CBD5E1" stroke="#64748B" stroke-width="1.2" />
              <circle cx="147" cy="43.5" r="2.2" fill="#FDA4AF" />
              <!-- Mouse eye & nose -->
              <circle cx="152" cy="49.5" r="1.4" fill="#0F172A" />
              <circle cx="156.5" cy="51.5" r="1.7" fill="#F43F5E" />
            </g>
          </svg>

          <div class="ground-line" aria-hidden="true"></div>
        </div>
        <p class="loader-message">{{ message }}</p>
      </div>
    </div>
  `,
  styles: [`
    .dog-loader-overlay {
      position: absolute;
      inset: 0;
      z-index: 30;
      background: rgba(255, 255, 255, 0.88);
      backdrop-filter: blur(6px);
      -webkit-backdrop-filter: blur(6px);
      border-radius: inherit;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1.5rem;
    }

    .dog-loader-card {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.65rem;
      text-align: center;
    }

    .dog-track {
      position: relative;
      width: 210px;
      height: 82px;
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .running-pet-svg {
      width: 175px;
      height: 72px;
      position: relative;
      z-index: 2;
    }

    .pet-body {
      animation: petBounce 0.42s ease-in-out infinite alternate;
      transform-origin: center;
    }

    .pet-shadow {
      animation: shadowPulse 0.42s ease-in-out infinite alternate;
      transform-origin: center;
    }

    .target-shadow {
      animation: shadowPulse 0.36s ease-in-out infinite alternate;
      transform-origin: center;
    }

    .dog-tail {
      animation: tailWag 0.25s ease-in-out infinite alternate;
      transform-origin: 30px 34px;
    }

    .cat-tail {
      animation: catTailSwish 0.38s ease-in-out infinite alternate;
      transform-origin: 31px 35px;
    }

    .dog-ear {
      animation: earFlap 0.42s ease-in-out infinite alternate;
      transform-origin: 79px 19px;
    }

    .bone-chase {
      animation: targetBob 0.38s ease-in-out infinite alternate;
      transform-origin: 140px 32px;
    }

    .mouse-chase {
      animation: mouseScurry 0.34s ease-in-out infinite alternate;
      transform-origin: 143px 51px;
    }

    .mouse-tail {
      animation: tailWag 0.22s ease-in-out infinite alternate;
      transform-origin: 130px 53px;
    }

    .leg-front-a {
      animation: legSwingA 0.42s ease-in-out infinite alternate;
      transform-origin: 72px 44px;
    }

    .leg-front-b {
      animation: legSwingB 0.42s ease-in-out infinite alternate;
      transform-origin: 77px 44px;
    }

    .leg-back-a {
      animation: legSwingB 0.42s ease-in-out infinite alternate;
      transform-origin: 38px 44px;
    }

    .leg-back-b {
      animation: legSwingA 0.42s ease-in-out infinite alternate;
      transform-origin: 43px 44px;
    }

    .paw-trail {
      position: absolute;
      left: 0;
      right: 0;
      bottom: 12px;
      display: flex;
      gap: 22px;
      animation: trackScroll 0.85s linear infinite;
      opacity: 0.45;
      font-size: 0.72rem;
    }

    .ground-line {
      position: absolute;
      left: 12px;
      right: 12px;
      bottom: 8px;
      height: 2px;
      background: linear-gradient(90deg, transparent, #248B58, transparent);
      border-radius: 999px;
    }

    .loader-message {
      margin: 0;
      font-size: 0.92rem;
      font-weight: 700;
      color: #155C3B;
      letter-spacing: 0.01em;
    }

    @keyframes petBounce {
      from { transform: translateY(1px) rotate(-1deg); }
      to { transform: translateY(-4px) rotate(1.5deg); }
    }

    @keyframes shadowPulse {
      from { transform: scaleX(1); opacity: 0.16; }
      to { transform: scaleX(0.84); opacity: 0.09; }
    }

    @keyframes tailWag {
      from { transform: rotate(-10deg); }
      to { transform: rotate(14deg); }
    }

    @keyframes catTailSwish {
      from { transform: rotate(-8deg); }
      to { transform: rotate(12deg); }
    }

    @keyframes earFlap {
      from { transform: rotate(-5deg); }
      to { transform: rotate(8deg); }
    }

    @keyframes targetBob {
      from { transform: translate(0, 1px) rotate(-8deg); }
      to { transform: translate(4px, -4px) rotate(6deg); }
    }

    @keyframes mouseScurry {
      from { transform: translate(0, 1px); }
      to { transform: translate(5px, -2px); }
    }

    @keyframes legSwingA {
      from { transform: rotate(-22deg); }
      to { transform: rotate(24deg); }
    }

    @keyframes legSwingB {
      from { transform: rotate(24deg); }
      to { transform: rotate(-22deg); }
    }

    @keyframes trackScroll {
      from { transform: translateX(30px); }
      to { transform: translateX(-30px); }
    }

    @media (prefers-reduced-motion: reduce) {
      .pet-body, .pet-shadow, .target-shadow, .dog-tail, .cat-tail, .dog-ear,
      .bone-chase, .mouse-chase, .mouse-tail,
      .leg-front-a, .leg-front-b, .leg-back-a, .leg-back-b, .paw-trail {
        animation: none;
      }
    }
  `]
})
export class RunningDogLoaderComponent {
  @Input() message: string = 'Fetching your account...';
  readonly variant: 'dog' | 'cat' = Math.random() < 0.5 ? 'dog' : 'cat';
}
