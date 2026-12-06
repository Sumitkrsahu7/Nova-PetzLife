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
          <svg class="running-dog-svg" viewBox="0 0 120 72" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
            <!-- Ground shadow -->
            <ellipse class="dog-shadow" cx="60" cy="64" rx="28" ry="4" fill="#155C3B" fill-opacity="0.14" />
            <!-- Dog body group -->
            <g class="dog-body">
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
      width: 170px;
      height: 82px;
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .running-dog-svg {
      width: 120px;
      height: 72px;
      position: relative;
      z-index: 2;
    }

    .dog-body {
      animation: dogBounce 0.42s ease-in-out infinite alternate;
      transform-origin: center;
    }

    .dog-shadow {
      animation: shadowPulse 0.42s ease-in-out infinite alternate;
      transform-origin: center;
    }

    .dog-tail {
      animation: tailWag 0.25s ease-in-out infinite alternate;
      transform-origin: 30px 34px;
    }

    .dog-ear {
      animation: earFlap 0.42s ease-in-out infinite alternate;
      transform-origin: 79px 19px;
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
      gap: 18px;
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

    @keyframes dogBounce {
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

    @keyframes earFlap {
      from { transform: rotate(-5deg); }
      to { transform: rotate(8deg); }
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
      .dog-body, .dog-shadow, .dog-tail, .dog-ear,
      .leg-front-a, .leg-front-b, .leg-back-a, .leg-back-b, .paw-trail {
        animation: none;
      }
    }
  `]
})
export class RunningDogLoaderComponent {
  @Input() message: string = 'Fetching your account...';
}
