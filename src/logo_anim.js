import gsap from 'gsap';

// =========================================================================
// HUMAN TOYBOX — Title Logo Multi-Part GSAP Intro & Idle Animation Controller
// =========================================================================

let introTl = null;
let idleAnims = [];
let isTitleActive = false;
let visibilityHooked = false;

function prefersReducedMotion() {
  return typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function getStage() {
  return document.getElementById('title-logo-stage');
}

function killAllLogoAnims() {
  if (introTl) {
    introTl.kill();
    introTl = null;
  }
  idleAnims.forEach((a) => a.kill());
  idleAnims = [];
}

function setAllPartsAtRest(stage) {
  const parts = stage.querySelectorAll('.logo-part, .logo-breath-group');
  gsap.set(parts, { clearProps: 'transform,opacity' });
  gsap.set(parts, { opacity: 1, x: 0, y: 0, xPercent: 0, yPercent: 0, scale: 1, scaleX: 1, scaleY: 1, rotation: 0 });
}

function startIdleAnims(stage) {
  idleAnims.forEach((a) => a.kill());
  idleAnims = [];

  if (!isTitleActive || prefersReducedMotion()) return;

  // 1. Text + Ribbon whole group: ultra-subtle breathing float (±1.8px)
  const breathGroup = stage.querySelector('.logo-breath-group');
  if (breathGroup) {
    idleAnims.push(
      gsap.fromTo(
        breathGroup,
        { y: 1.5 },
        { y: -2.0, duration: 3.4, ease: 'sine.inOut', yoyo: true, repeat: -1 }
      )
    );
  }

  // 2. Five live-action human stickers: desynchronized gentle float + slight tilt
  const stickerConfigs = [
    { sel: '[data-logo-part="human_1"]', y: -5.5, rot: -2.8, dur: 3.4, delay: 0.0 },
    { sel: '[data-logo-part="human_2"]', y: -4.8, rot: 2.6,  dur: 4.1, delay: 0.65 },
    { sel: '[data-logo-part="human_3"]', y: -5.2, rot: -2.4, dur: 4.6, delay: 1.25 },
    { sel: '[data-logo-part="human_4"]', y: -4.5, rot: 2.9,  dur: 3.7, delay: 0.35 },
    { sel: '[data-logo-part="human_5"]', y: -5.0, rot: -2.5, dur: 4.3, delay: 0.95 }
  ];
  stickerConfigs.forEach((cfg) => {
    const el = stage.querySelector(cfg.sel);
    if (!el) return;
    const tw = gsap.to(el, {
      y: cfg.y,
      rotation: cfg.rot,
      duration: cfg.dur * 0.5,
      ease: 'sine.inOut',
      yoyo: true,
      repeat: -1,
      delay: cfg.delay
    });
    idleAnims.push(tw);
  });

  // 3. Wind-up key: periodic subtle mechanical wind-up click swing every few seconds
  const windup = stage.querySelector('[data-logo-part="windup"]');
  if (windup) {
    const wtl = gsap.timeline({ repeat: -1, repeatDelay: 2.9, delay: 0.9 });
    wtl
      .to(windup, { rotation: 14, duration: 0.22, ease: 'power2.inOut' })
      .to(windup, { rotation: 10, duration: 0.11, ease: 'power1.out' })
      .to(windup, { rotation: 23, duration: 0.22, ease: 'power2.inOut' })
      .to(windup, { rotation: 0, duration: 0.45, ease: 'elastic.out(1, 0.55)' });
    idleAnims.push(wtl);
  }

  // 4. Stars & confetti clusters: subtle twinkle + micro sway
  const decoConfigs = [
    { sel: '[data-logo-part="deco_top_left"]',  y: -2.5, rot: -1.4, opacity: 0.82, dur: 2.8, delay: 0.1 },
    { sel: '[data-logo-part="deco_top_right"]', y: -2.5, rot: 1.5,  opacity: 0.84, dur: 3.3, delay: 0.7 },
    { sel: '[data-logo-part="deco_left"]',      y: 2.2,  rot: -1.2, opacity: 0.85, dur: 3.6, delay: 0.4 },
    { sel: '[data-logo-part="deco_right"]',     y: -2.2, rot: 1.3,  opacity: 0.84, dur: 3.1, delay: 1.1 }
  ];
  decoConfigs.forEach((cfg) => {
    const el = stage.querySelector(cfg.sel);
    if (!el) return;
    idleAnims.push(
      gsap.to(el, {
        y: cfg.y,
        rotation: cfg.rot,
        opacity: cfg.opacity,
        duration: cfg.dur * 0.5,
        ease: 'sine.inOut',
        yoyo: true,
        repeat: -1,
        delay: cfg.delay
      })
    );
  });

  // Center 4-point star sparkle
  const centerStar = stage.querySelector('[data-logo-part="deco_center_star"]');
  if (centerStar) {
    idleAnims.push(
      gsap.to(centerStar, {
        scale: 1.16,
        rotation: 12,
        opacity: 0.82,
        duration: 1.15,
        ease: 'sine.inOut',
        yoyo: true,
        repeat: -1
      })
    );
  }

  // Behind-text comic bursts: barely-there rhythmic energy pulse
  const burstL = stage.querySelector('[data-logo-part="burst_left"]');
  const burstR = stage.querySelector('[data-logo-part="burst_right"]');
  if (burstL) {
    idleAnims.push(
      gsap.to(burstL, { scale: 1.03, duration: 1.6, ease: 'sine.inOut', yoyo: true, repeat: -1 })
    );
  }
  if (burstR) {
    idleAnims.push(
      gsap.to(burstR, { scale: 1.03, duration: 1.85, ease: 'sine.inOut', yoyo: true, repeat: -1, delay: 0.5 })
    );
  }
}

function bindVisibilityOnce() {
  if (visibilityHooked) return;
  visibilityHooked = true;
  document.addEventListener('visibilitychange', () => {
    if (!isTitleActive) return;
    if (document.hidden) {
      pauseTitleLogoAnim(false);
    } else {
      resumeTitleLogoAnim();
    }
  });
}

/**
 * Play full 1.45s toybox pop-out intro animation, then transition into subtle idle loops.
 */
export function playTitleLogoIntro() {
  const stage = getStage();
  if (!stage) return;

  bindVisibilityOnce();
  isTitleActive = true;
  stage.classList.remove('logo-paused');
  stage.classList.add('logo-animated');

  const lockup = stage.closest('.title-hero-lockup');
  if (lockup) lockup.classList.remove('logo-bg-paused');

  killAllLogoAnims();

  if (prefersReducedMotion()) {
    setAllPartsAtRest(stage);
    return;
  }

  const humanLetters = [
    stage.querySelector('[data-logo-part="human_h"]'),
    stage.querySelector('[data-logo-part="human_u"]'),
    stage.querySelector('[data-logo-part="human_m"]'),
    stage.querySelector('[data-logo-part="human_a"]'),
    stage.querySelector('[data-logo-part="human_n"]')
  ].filter(Boolean);

  const toyboxLetters = [
    stage.querySelector('[data-logo-part="toybox_t"]'),
    stage.querySelector('[data-logo-part="toybox_o1"]'),
    stage.querySelector('[data-logo-part="toybox_y"]'),
    stage.querySelector('[data-logo-part="toybox_b"]'),
    stage.querySelector('[data-logo-part="toybox_o2"]'),
    stage.querySelector('[data-logo-part="toybox_x"]')
  ].filter(Boolean);

  const ribbon = stage.querySelector('[data-logo-part="ribbon"]');
  const burstL = stage.querySelector('[data-logo-part="burst_left"]');
  const burstR = stage.querySelector('[data-logo-part="burst_right"]');
  const windup = stage.querySelector('[data-logo-part="windup"]');
  const decoTL = stage.querySelector('[data-logo-part="deco_top_left"]');
  const decoTR = stage.querySelector('[data-logo-part="deco_top_right"]');
  const decoL  = stage.querySelector('[data-logo-part="deco_left"]');
  const decoR  = stage.querySelector('[data-logo-part="deco_right"]');
  const decoStar = stage.querySelector('[data-logo-part="deco_center_star"]');
  const h1 = stage.querySelector('[data-logo-part="human_1"]');
  const h2 = stage.querySelector('[data-logo-part="human_2"]');
  const h3 = stage.querySelector('[data-logo-part="human_3"]');
  const h4 = stage.querySelector('[data-logo-part="human_4"]');
  const h5 = stage.querySelector('[data-logo-part="human_5"]');
  const breathGroup = stage.querySelector('.logo-breath-group');

  if (breathGroup) {
    gsap.set(breathGroup, { y: 0, x: 0, scale: 1, rotation: 0 });
  }

  const tl = gsap.timeline({
    defaults: { overwrite: 'auto' },
    onComplete: () => {
      introTl = null;
      startIdleAnims(stage);
    }
  });
  introTl = tl;

  // --- Phase 1 (0.00s ~ 0.68s): HUMAN letters pop in H -> U -> M -> A -> N ---
  const humanInitRot = [-13, 9, -7, 10, -12];
  tl.fromTo(
    humanLetters,
    {
      opacity: 0,
      scale: 0.28,
      y: 26,
      rotation: (i) => humanInitRot[i] || 0
    },
    {
      opacity: 1,
      scale: 1,
      y: 0,
      rotation: 0,
      duration: 0.44,
      stagger: 0.056,
      ease: 'back.out(2.05)'
    },
    0.04
  );

  // Upper stickers & upper confetti launch outward from behind HUMAN (toybox burst!)
  if (h1) {
    tl.fromTo(
      h1,
      { opacity: 0, scale: 0.2, xPercent: 210, yPercent: 68, rotation: 40 },
      { opacity: 1, scale: 1, xPercent: 0, yPercent: 0, rotation: 0, duration: 0.50, ease: 'back.out(1.65)' },
      0.16
    );
  }
  if (h2) {
    tl.fromTo(
      h2,
      { opacity: 0, scale: 0.2, xPercent: 68, yPercent: 185, rotation: -44 },
      { opacity: 1, scale: 1, xPercent: 0, yPercent: 0, rotation: 0, duration: 0.50, ease: 'back.out(1.65)' },
      0.22
    );
  }
  if (h3) {
    tl.fromTo(
      h3,
      { opacity: 0, scale: 0.2, xPercent: -95, yPercent: 165, rotation: 46 },
      { opacity: 1, scale: 1, xPercent: 0, yPercent: 0, rotation: 0, duration: 0.50, ease: 'back.out(1.65)' },
      0.29
    );
  }
  if (decoTL) {
    tl.fromTo(
      decoTL,
      { opacity: 0, scale: 0.25, xPercent: 32, yPercent: 110, rotation: -16 },
      { opacity: 1, scale: 1, xPercent: 0, yPercent: 0, rotation: 0, duration: 0.46, ease: 'back.out(1.5)' },
      0.20
    );
  }
  if (decoTR) {
    tl.fromTo(
      decoTR,
      { opacity: 0, scale: 0.25, xPercent: -32, yPercent: 100, rotation: 16 },
      { opacity: 1, scale: 1, xPercent: 0, yPercent: 0, rotation: 0, duration: 0.46, ease: 'back.out(1.5)' },
      0.27
    );
  }

  // --- Phase 2 (0.36s ~ 1.15s): TOYBOX letters pop in T -> O -> Y -> B -> O -> X ---
  const toyInitRot = [-11, 8, -9, 7, -8, 12];
  tl.fromTo(
    toyboxLetters,
    {
      opacity: 0,
      scale: 0.3,
      y: 30,
      rotation: (i) => toyInitRot[i] || 0
    },
    {
      opacity: 1,
      scale: 1,
      y: 0,
      rotation: 0,
      duration: 0.45,
      stagger: 0.055,
      ease: 'back.out(1.9)'
    },
    0.36
  );

  // Left & Right comic explosions pop from behind the letters
  if (burstL) {
    tl.fromTo(
      burstL,
      { opacity: 0, scale: 0.15, xPercent: 26, rotation: -12 },
      { opacity: 1, scale: 1, xPercent: 0, rotation: 0, duration: 0.42, ease: 'back.out(2.05)' },
      0.46
    );
  }
  if (burstR) {
    tl.fromTo(
      burstR,
      { opacity: 0, scale: 0.15, xPercent: -26, rotation: 12 },
      { opacity: 1, scale: 1, xPercent: 0, rotation: 0, duration: 0.42, ease: 'back.out(2.05)' },
      0.62
    );
  }

  // Wind-up key slides out from behind X and turns slightly with a toy click
  if (windup) {
    tl.fromTo(
      windup,
      { opacity: 0, scale: 0.42, xPercent: -44, yPercent: 38, rotation: -34 },
      { opacity: 1, scale: 1, xPercent: 0, yPercent: 0, rotation: 16, duration: 0.38, ease: 'back.out(1.7)' },
      0.68
    ).to(
      windup,
      { rotation: 0, duration: 0.24, ease: 'power2.out' },
      1.06
    );
  }

  // Lower human stickers & outer stars scatter outward from behind TOYBOX
  if (h4) {
    tl.fromTo(
      h4,
      { opacity: 0, scale: 0.2, xPercent: 225, yPercent: -75, rotation: -42 },
      { opacity: 1, scale: 1, xPercent: 0, yPercent: 0, rotation: 0, duration: 0.48, ease: 'back.out(1.65)' },
      0.54
    );
  }
  if (h5) {
    tl.fromTo(
      h5,
      { opacity: 0, scale: 0.2, xPercent: -225, yPercent: -80, rotation: 44 },
      { opacity: 1, scale: 1, xPercent: 0, yPercent: 0, rotation: 0, duration: 0.48, ease: 'back.out(1.65)' },
      0.66
    );
  }
  if (decoL) {
    tl.fromTo(
      decoL,
      { opacity: 0, scale: 0.3, xPercent: 85, rotation: -12 },
      { opacity: 1, scale: 1, xPercent: 0, rotation: 0, duration: 0.46, ease: 'back.out(1.5)' },
      0.56
    );
  }
  if (decoR) {
    tl.fromTo(
      decoR,
      { opacity: 0, scale: 0.3, xPercent: -85, rotation: 12 },
      { opacity: 1, scale: 1, xPercent: 0, rotation: 0, duration: 0.46, ease: 'back.out(1.5)' },
      0.68
    );
  }
  if (decoStar) {
    tl.fromTo(
      decoStar,
      { opacity: 0, scale: 0, rotation: -135 },
      { opacity: 1, scale: 1, rotation: 0, duration: 0.40, ease: 'back.out(2.2)' },
      0.76
    );
  }

  // --- Phase 3 (0.86s ~ 1.38s): Bottom ribbon pops in ---
  if (ribbon) {
    tl.fromTo(
      ribbon,
      { opacity: 0, scaleX: 0.42, scaleY: 0.52, yPercent: -28 },
      { opacity: 1, scaleX: 1, scaleY: 1, yPercent: 0, duration: 0.50, ease: 'back.out(1.75)' },
      0.86
    );
  }
}

/**
 * Pause all title logo animations when leaving #screen-title (or tab backgrounded)
 * so physics battles get 100% CPU/GPU budget.
 */
export function pauseTitleLogoAnim(markInactive = true) {
  if (markInactive) isTitleActive = false;
  if (introTl) introTl.pause();
  idleAnims.forEach((a) => a.pause());

  const stage = getStage();
  if (stage) {
    stage.classList.add('logo-paused');
    const lockup = stage.closest('.title-hero-lockup');
    if (lockup) lockup.classList.add('logo-bg-paused');
  }
}

/**
 * Resume paused logo animations (e.g., when returning to visible browser tab on title screen).
 */
export function resumeTitleLogoAnim() {
  const stage = getStage();
  if (!stage) return;
  isTitleActive = true;
  stage.classList.remove('logo-paused');
  const lockup = stage.closest('.title-hero-lockup');
  if (lockup) lockup.classList.remove('logo-bg-paused');

  if (introTl) {
    introTl.resume();
  } else if (idleAnims.length > 0) {
    idleAnims.forEach((a) => a.resume());
  } else {
    startIdleAnims(stage);
  }
}
