import type {
  MotionAnimKind,
  MotionBackgroundKind,
  MotionCameraMove,
  MotionGraphicClip,
  MotionGraphicKind,
  StickmanCharacter,
  StickmanExpression,
  StickmanPose,
  StickmanPropItem,
  StickmanPropType,
} from '../types/studio';
import { nextClipId } from './renderer';

export const MOTION_KIND_LABELS: Record<MotionGraphicKind, string> = {
  stickman: 'Stickman Scene',
  chart: 'Animated Chart',
  counter: 'Number Counter',
  mapRoute: 'Route Map (Schematic)',
  timelineBar: 'Milestone Timeline',
  lowerThird: 'Lower Third',
  chapterTitle: 'Chapter Title',
  arrowLabel: 'Callout Arrow & Label',
};

export const STICKMAN_POSE_LABELS: Record<StickmanPose, string> = {
  idle: 'Idle / Standing',
  walk: 'Walking',
  run: 'Running',
  sit: 'Sitting',
  jump: 'Jumping',
  point: 'Pointing',
  wave: 'Waving',
  present: 'Presenting / Explaining',
  think: 'Thinking (chin)',
  celebrate: 'Celebrating',
  worry: 'Worried (hands to head)',
  type: 'Typing at desk',
};

export const STICKMAN_EXPRESSION_LABELS: Record<StickmanExpression, string> = {
  neutral: 'Neutral',
  happy: 'Happy',
  worried: 'Worried',
  surprised: 'Surprised',
  determined: 'Determined',
  sad: 'Sad',
};

export const STICKMAN_PROP_LABELS: Record<StickmanPropType, string> = {
  wallet: 'Wallet',
  money_flying: 'Money flying away',
  chart_falling: 'Falling chart board',
  chart_rising: 'Rising chart board',
  laptop: 'Laptop',
  briefcase: 'Briefcase',
  megaphone: 'Megaphone',
  lightbulb: 'Lightbulb idea',
  clock: 'Clock',
  magnifying_glass: 'Magnifying glass',
  contract: 'Document / Contract',
  shield: 'Shield',
};

export const MOTION_BG_LABELS: Record<MotionBackgroundKind, string> = {
  transparent: 'Transparent overlay (over photo)',
  whiteboard: 'Clean Whiteboard',
  blueprint: 'Engineering Blueprint',
  slate: 'Dark Studio Slate',
  studio: 'Soft Documentary Backdrop',
  warmPaper: 'Warm Editorial Paper',
  office: 'Minimal Office Room',
  stage: 'Spotlight Stage',
};

export const MOTION_CAMERA_LABELS: Record<MotionCameraMove, string> = {
  none: 'Static camera',
  zoomIn: 'Push in',
  zoomOut: 'Pull back',
  panLeft: 'Pan left',
  panRight: 'Pan right',
};

export function createDefaultMotionClip(
  kind: MotionGraphicKind,
  startMs: number,
  endMs: number,
  preset?: 'losingMoney' | 'default'
): MotionGraphicClip {
  const s = Math.max(0, Math.round(startMs));
  const e = Math.max(s + 800, Math.round(endMs));

  if (kind === 'stickman' && preset === 'losingMoney') {
    return {
      id: nextClipId('gfx'),
      kind: 'stickman',
      title: 'Losing Money Scene',
      startMs: s,
      endMs: e,
      opacity: 1,
      enterAnim: 'fade',
      exitAnim: 'fade',
      unverified: false,
      stickman: {
        background: 'whiteboard',
        cameraMove: 'zoomIn',
        sceneLabel: 'Financial Pressure',
        characters: [
          {
            id: nextClipId('char'),
            label: 'Founder',
            pose: 'worry',
            expression: 'worried',
            x: 0.34,
            y: 0.68,
            scale: 1,
            facing: 'right',
            color: '#1e293b',
            strokeWidth: 4,
            hasTie: true,
            speechText: 'Costs keep rising!',
          },
        ],
        props: [
          {
            id: nextClipId('prop'),
            type: 'wallet',
            x: 0.54,
            y: 0.58,
            scale: 1,
          },
          {
            id: nextClipId('prop'),
            type: 'money_flying',
            x: 0.58,
            y: 0.4,
            scale: 1.05,
          },
          {
            id: nextClipId('prop'),
            type: 'chart_falling',
            x: 0.77,
            y: 0.48,
            scale: 1.15,
            label: 'Revenue',
          },
        ],
      },
    };
  }

  switch (kind) {
    case 'stickman':
      return {
        id: nextClipId('gfx'),
        kind: 'stickman',
        title: 'Stickman Scene',
        startMs: s,
        endMs: e,
        opacity: 1,
        enterAnim: 'fade',
        exitAnim: 'fade',
        stickman: {
          background: 'transparent',
          cameraMove: 'none',
          characters: [
            {
              id: nextClipId('char'),
              label: 'Presenter',
              pose: 'present',
              expression: 'happy',
              x: 0.32,
              y: 0.7,
              scale: 1,
              facing: 'right',
              color: '#f8fafc',
              strokeWidth: 4.5,
              hasTie: true,
            },
          ],
          props: [
            {
              id: nextClipId('prop'),
              type: 'lightbulb',
              x: 0.62,
              y: 0.38,
              scale: 1,
            },
          ],
        },
      };

    case 'chart':
      return {
        id: nextClipId('gfx'),
        kind: 'chart',
        title: 'Animated Chart',
        startMs: s,
        endMs: e,
        opacity: 0.96,
        enterAnim: 'slideUp',
        exitAnim: 'fade',
        unverified: true,
        unverifiedReason: 'Sample placeholders — replace with your verified numbers.',
        chart: {
          variant: 'bar',
          heading: 'Enter Your Metric Title',
          unit: '%',
          accentColor: '#ffb224',
          background: 'slate',
          items: [
            { label: 'Phase 1', value: 25 },
            { label: 'Phase 2', value: 48 },
            { label: 'Phase 3', value: 76 },
          ],
        },
      };

    case 'counter':
      return {
        id: nextClipId('gfx'),
        kind: 'counter',
        title: 'Number Counter',
        startMs: s,
        endMs: e,
        opacity: 0.96,
        enterAnim: 'pop',
        exitAnim: 'fade',
        unverified: true,
        unverifiedReason: 'Placeholder count — replace with a verified statistic.',
        counter: {
          heading: 'Key Figure',
          startValue: 0,
          endValue: 100,
          prefix: '',
          suffix: '%',
          decimals: 0,
          subtext: 'Update with verified source',
          accentColor: '#ffb224',
          background: 'slate',
        },
      };

    case 'mapRoute':
      return {
        id: nextClipId('gfx'),
        kind: 'mapRoute',
        title: 'Schematic Route',
        startMs: s,
        endMs: e,
        opacity: 0.96,
        enterAnim: 'fade',
        exitAnim: 'fade',
        unverified: true,
        unverifiedReason: 'Schematic diagram (no borders drawn) — confirm route stops.',
        mapRoute: {
          heading: 'Route Overview',
          note: 'Schematic route diagram',
          accentColor: '#38bdf8',
          background: 'blueprint',
          waypoints: [
            { x: 0.2, y: 0.65, label: 'Origin' },
            { x: 0.5, y: 0.42, label: 'Stop 2' },
            { x: 0.8, y: 0.55, label: 'Destination' },
          ],
        },
      };

    case 'timelineBar':
      return {
        id: nextClipId('gfx'),
        kind: 'timelineBar',
        title: 'Milestone Timeline',
        startMs: s,
        endMs: e,
        opacity: 0.96,
        enterAnim: 'slideUp',
        exitAnim: 'fade',
        unverified: true,
        unverifiedReason: 'Sample milestone labels — enter verified dates.',
        timelineBar: {
          heading: 'Key Milestones',
          accentColor: '#ffb224',
          background: 'slate',
          events: [
            { dateLabel: 'Step 1', label: 'Beginning' },
            { dateLabel: 'Step 2', label: 'Turning Point' },
            { dateLabel: 'Step 3', label: 'Outcome' },
          ],
        },
      };

    case 'lowerThird':
      return {
        id: nextClipId('gfx'),
        kind: 'lowerThird',
        title: 'Lower Third',
        startMs: s,
        endMs: e,
        opacity: 1,
        enterAnim: 'slideUp',
        exitAnim: 'fade',
        lowerThird: {
          headline: 'Dr. Elena Rostova',
          subheadline: 'Lead Historian · Archive Interviews',
          accentColor: '#ffb224',
          align: 'left',
        },
      };

    case 'chapterTitle':
      return {
        id: nextClipId('gfx'),
        kind: 'chapterTitle',
        title: 'Chapter Title',
        startMs: s,
        endMs: e,
        opacity: 1,
        enterAnim: 'fade',
        exitAnim: 'fade',
        chapterTitle: {
          kicker: 'CHAPTER 01',
          heading: 'The Turning Point',
          subtitle: 'Documentary section title',
          accentColor: '#ffb224',
          background: 'studio',
        },
      };

    case 'arrowLabel':
      return {
        id: nextClipId('gfx'),
        kind: 'arrowLabel',
        title: 'Callout Arrow',
        startMs: s,
        endMs: e,
        opacity: 1,
        enterAnim: 'draw',
        exitAnim: 'fade',
        arrowLabel: {
          label: 'Key Detail',
          fromX: 0.28,
          fromY: 0.34,
          toX: 0.52,
          toY: 0.5,
          color: '#ffb224',
          strokeWidth: 4,
        },
      };
  }
}

function easeOutCubic(u: number): number {
  const c = Math.max(0, Math.min(1, u));
  return 1 - Math.pow(1 - c, 3);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, rad);
  } else {
    ctx.rect(x, y, w, h);
  }
}

function drawBackgroundLayer(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  bg: MotionBackgroundKind
) {
  if (bg === 'transparent') return;

  ctx.save();
  if (bg === 'whiteboard') {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(148,163,184,0.16)';
    ctx.lineWidth = 1;
    const step = Math.round(W / 24);
    for (let x = step; x < W; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let y = step; y < H; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }
  } else if (bg === 'blueprint') {
    const gr = ctx.createLinearGradient(0, 0, W, H);
    gr.addColorStop(0, '#0b2545');
    gr.addColorStop(1, '#133b6e');
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(125,211,252,0.14)';
    ctx.lineWidth = 1;
    const step = Math.round(W / 22);
    for (let x = step; x < W; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let y = step; y < H; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }
  } else if (bg === 'warmPaper') {
    ctx.fillStyle = '#f3ece0';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(120, 95, 70, 0.14)';
    ctx.lineWidth = 2;
    ctx.strokeRect(W * 0.04, H * 0.05, W * 0.92, H * 0.9);
  } else if (bg === 'office') {
    ctx.fillStyle = '#1e2430';
    ctx.fillRect(0, 0, W, H);
    // Floor line & subtle window outline
    ctx.fillStyle = '#141821';
    ctx.fillRect(0, H * 0.72, W, H * 0.28);
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 2;
    ctx.strokeRect(W * 0.7, H * 0.12, W * 0.2, H * 0.34);
    ctx.beginPath();
    ctx.moveTo(W * 0.8, H * 0.12);
    ctx.lineTo(W * 0.8, H * 0.46);
    ctx.moveTo(W * 0.7, H * 0.29);
    ctx.lineTo(W * 0.9, H * 0.29);
    ctx.stroke();
  } else if (bg === 'stage') {
    ctx.fillStyle = '#090b10';
    ctx.fillRect(0, 0, W, H);
    const spot = ctx.createRadialGradient(W * 0.5, H * 0.15, 10, W * 0.5, H * 0.55, W * 0.55);
    spot.addColorStop(0, 'rgba(255, 196, 86, 0.28)');
    spot.addColorStop(1, 'rgba(9, 11, 16, 0)');
    ctx.fillStyle = spot;
    ctx.fillRect(0, 0, W, H);
  } else if (bg === 'studio') {
    const gr = ctx.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, '#161b24');
    gr.addColorStop(1, '#0b0e13');
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, W, H);
  } else {
    // slate
    ctx.fillStyle = '#12161e';
    ctx.fillRect(0, 0, W, H);
  }
  ctx.restore();
}

function isLightBg(bg: MotionBackgroundKind): boolean {
  return bg === 'whiteboard' || bg === 'warmPaper';
}

function drawStickmanCharacter(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  char: StickmanCharacter,
  clipTimeSec: number,
  bg: MotionBackgroundKind
) {
  const unit = Math.min(W, H) * 0.24 * Math.max(0.4, Math.min(2.2, char.scale));
  const cx = char.x * W;
  const groundY = char.y * H;
  const dir = char.facing === 'left' ? -1 : 1;
  const stroke = Math.max(2, (char.strokeWidth ?? 4) * (Math.min(W, H) / 720));

  const t = clipTimeSec;
  const cycle = Math.sin(t * 7);
  const fastCycle = Math.sin(t * 12);
  const slowBob = Math.sin(t * 3) * 0.03;

  // Joint offsets in normalized character units (head top ~ -1.85*u to feet at 0)
  let hipX = 0;
  let hipY = -0.68;
  let shoulderX = 0;
  let shoulderY = -1.28;
  let headX = 0;
  let headY = -1.58;

  let lKnee = { x: -0.14, y: -0.34 };
  let lFoot = { x: -0.18, y: 0 };
  let rKnee = { x: 0.14, y: -0.34 };
  let rFoot = { x: 0.18, y: 0 };

  let lElbow = { x: -0.22, y: -1.0 };
  let lHand = { x: -0.26, y: -0.72 };
  let rElbow = { x: 0.22, y: -1.0 };
  let rHand = { x: 0.26, y: -0.72 };

  switch (char.pose) {
    case 'walk': {
      const stride = Math.sin(t * 6.5) * 0.24;
      const liftL = Math.max(0, Math.cos(t * 6.5)) * 0.12;
      const liftR = Math.max(0, -Math.cos(t * 6.5)) * 0.12;
      hipY = -0.66 - Math.abs(Math.sin(t * 6.5)) * 0.04;
      shoulderY = hipY - 0.6;
      headY = shoulderY - 0.3;
      lFoot = { x: -stride, y: -liftL };
      rFoot = { x: stride, y: -liftR };
      lKnee = { x: -stride * 0.4 + 0.05 * dir, y: -0.34 - liftL * 0.6 };
      rKnee = { x: stride * 0.4 + 0.05 * dir, y: -0.34 - liftR * 0.6 };
      lHand = { x: stride * 0.85, y: -0.76 };
      rHand = { x: -stride * 0.85, y: -0.76 };
      lElbow = { x: stride * 0.4, y: -1.02 };
      rElbow = { x: -stride * 0.4, y: -1.02 };
      break;
    }
    case 'run': {
      const stride = Math.sin(t * 11) * 0.36;
      const bounce = Math.abs(Math.cos(t * 11)) * 0.1;
      hipY = -0.64 - bounce;
      shoulderX = 0.12 * dir;
      shoulderY = hipY - 0.56;
      headX = 0.16 * dir;
      headY = shoulderY - 0.28;
      lFoot = { x: -stride, y: -Math.max(0, Math.cos(t * 11)) * 0.2 };
      rFoot = { x: stride, y: -Math.max(0, -Math.cos(t * 11)) * 0.2 };
      lKnee = { x: -stride * 0.3 + 0.12 * dir, y: hipY + 0.3 };
      rKnee = { x: stride * 0.3 + 0.12 * dir, y: hipY + 0.3 };
      lElbow = { x: shoulderX + stride * 0.45, y: shoulderY + 0.22 };
      rElbow = { x: shoulderX - stride * 0.45, y: shoulderY + 0.22 };
      lHand = { x: lElbow.x + 0.18 * dir, y: lElbow.y - 0.1 };
      rHand = { x: rElbow.x + 0.18 * dir, y: rElbow.y - 0.1 };
      break;
    }
    case 'sit': {
      hipY = -0.44;
      shoulderX = -0.04 * dir;
      shoulderY = -1.02;
      headX = shoulderX;
      headY = -1.32;
      lKnee = { x: 0.26 * dir, y: -0.42 };
      rKnee = { x: 0.34 * dir, y: -0.42 };
      lFoot = { x: 0.28 * dir, y: -0.02 };
      rFoot = { x: 0.38 * dir, y: -0.02 };
      lElbow = { x: 0.08 * dir, y: -0.76 };
      rElbow = { x: 0.18 * dir, y: -0.76 };
      lHand = { x: 0.34 * dir, y: -0.68 };
      rHand = { x: 0.42 * dir, y: -0.68 };
      break;
    }
    case 'jump': {
      const air = Math.abs(Math.sin(t * 4.5));
      const lift = air * 0.35;
      hipY = -0.68 - lift;
      shoulderY = hipY - 0.58;
      headY = shoulderY - 0.3;
      lKnee = { x: -0.18, y: hipY + 0.28 };
      rKnee = { x: 0.18, y: hipY + 0.28 };
      lFoot = { x: -0.26, y: hipY + 0.52 };
      rFoot = { x: 0.26, y: hipY + 0.52 };
      lElbow = { x: -0.24, y: shoulderY - 0.12 };
      rElbow = { x: 0.24, y: shoulderY - 0.12 };
      lHand = { x: -0.34, y: shoulderY - 0.36 };
      rHand = { x: 0.34, y: shoulderY - 0.36 };
      break;
    }
    case 'point': {
      hipY = -0.68 + slowBob;
      shoulderY = -1.28 + slowBob;
      headY = -1.58 + slowBob;
      const jab = Math.sin(t * 4) * 0.05 * dir;
      rElbow = { x: 0.28 * dir, y: -1.25 + slowBob };
      rHand = { x: 0.54 * dir + jab, y: -1.32 + slowBob };
      lElbow = { x: -0.2 * dir, y: -1.0 };
      lHand = { x: -0.22 * dir, y: -0.72 };
      break;
    }
    case 'wave': {
      hipY = -0.68 + slowBob;
      shoulderY = -1.28 + slowBob;
      headY = -1.58 + slowBob;
      const wag = Math.sin(t * 8) * 0.14;
      rElbow = { x: 0.3 * dir, y: -1.36 };
      rHand = { x: 0.38 * dir + wag, y: -1.68 };
      lElbow = { x: -0.22 * dir, y: -0.98 };
      lHand = { x: -0.25 * dir, y: -0.7 };
      break;
    }
    case 'present': {
      const gesture = Math.sin(t * 4.2) * 0.08;
      shoulderY = -1.28 + slowBob;
      headY = -1.58 + slowBob;
      lElbow = { x: -0.24 * dir, y: -1.05 };
      lHand = { x: -0.38 * dir, y: -1.18 + gesture };
      rElbow = { x: 0.26 * dir, y: -1.1 };
      rHand = { x: 0.48 * dir, y: -1.28 - gesture };
      break;
    }
    case 'think': {
      shoulderX = -0.03 * dir;
      headX = 0.04 * dir;
      rElbow = { x: 0.24 * dir, y: -1.14 };
      rHand = { x: 0.1 * dir, y: -1.44 };
      lElbow = { x: -0.2 * dir, y: -0.98 };
      lHand = { x: 0.04 * dir, y: -0.94 };
      break;
    }
    case 'celebrate': {
      const bounce = Math.abs(Math.sin(t * 6)) * 0.12;
      hipY = -0.68 - bounce;
      shoulderY = hipY - 0.58;
      headY = shoulderY - 0.3;
      lFoot.y = -bounce * 0.4;
      rFoot.y = -bounce * 0.4;
      lElbow = { x: -0.26, y: shoulderY - 0.14 };
      rElbow = { x: 0.26, y: shoulderY - 0.14 };
      lHand = { x: -0.34 + cycle * 0.05, y: shoulderY - 0.44 };
      rHand = { x: 0.34 - cycle * 0.05, y: shoulderY - 0.44 };
      break;
    }
    case 'worry': {
      const tremble = Math.sin(t * 14) * 0.015;
      hipY = -0.64;
      shoulderX = -0.05 * dir + tremble;
      shoulderY = -1.22;
      headX = 0.03 * dir + tremble;
      headY = -1.5;
      lElbow = { x: -0.28 + tremble, y: -1.4 };
      rElbow = { x: 0.28 + tremble, y: -1.4 };
      lHand = { x: headX - 0.16, y: headY - 0.05 };
      rHand = { x: headX + 0.16, y: headY - 0.05 };
      break;
    }
    case 'type': {
      hipY = -0.52;
      shoulderX = 0.08 * dir;
      shoulderY = -1.1;
      headX = 0.1 * dir;
      headY = -1.4;
      lKnee = { x: 0.22 * dir, y: -0.46 };
      rKnee = { x: 0.3 * dir, y: -0.46 };
      lFoot = { x: 0.22 * dir, y: 0 };
      rFoot = { x: 0.3 * dir, y: 0 };
      lElbow = { x: 0.16 * dir, y: -0.84 };
      rElbow = { x: 0.24 * dir, y: -0.84 };
      lHand = { x: 0.38 * dir, y: -0.82 + fastCycle * 0.03 };
      rHand = { x: 0.44 * dir, y: -0.82 - fastCycle * 0.03 };
      break;
    }
    default: {
      // idle subtle breathing
      shoulderY = -1.28 + slowBob;
      headY = -1.58 + slowBob;
      break;
    }
  }

  const pt = (p: { x: number; y: number }) => ({
    px: cx + p.x * unit,
    py: groundY + p.y * unit,
  });

  ctx.save();
  ctx.strokeStyle = char.color;
  ctx.fillStyle = char.color;
  ctx.lineWidth = stroke;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Soft floor shadow
  ctx.save();
  ctx.fillStyle = isLightBg(bg) ? 'rgba(15,23,42,0.12)' : 'rgba(0,0,0,0.38)';
  ctx.beginPath();
  ctx.ellipse(cx, groundY + 4, unit * 0.28, unit * 0.06, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const hip = pt({ x: hipX, y: hipY });
  const sh = pt({ x: shoulderX, y: shoulderY });
  const hd = pt({ x: headX, y: headY });

  const seg = (a: { px: number; py: number }, b: { px: number; py: number }) => {
    ctx.beginPath();
    ctx.moveTo(a.px, a.py);
    ctx.lineTo(b.px, b.py);
    ctx.stroke();
  };

  // Legs
  const lk = pt(lKnee);
  const lf = pt(lFoot);
  const rk = pt(rKnee);
  const rf = pt(rFoot);
  seg(hip, lk);
  seg(lk, lf);
  seg(hip, rk);
  seg(rk, rf);

  // Torso
  seg(hip, sh);

  // Optional tie for business scenes
  if (char.hasTie) {
    ctx.save();
    ctx.fillStyle = '#e11d48';
    ctx.beginPath();
    ctx.moveTo(sh.px, sh.py + stroke);
    ctx.lineTo(sh.px - unit * 0.045, sh.py + unit * 0.26);
    ctx.lineTo(sh.px, sh.py + unit * 0.34);
    ctx.lineTo(sh.px + unit * 0.045, sh.py + unit * 0.26);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Arms
  const le = pt(lElbow);
  const lh = pt(lHand);
  const re = pt(rElbow);
  const rh = pt(rHand);
  seg(sh, le);
  seg(le, lh);
  seg(sh, re);
  seg(re, rh);

  // Head circle (filled subtly so background grid doesn't distract inside face)
  const headR = unit * 0.22;
  ctx.beginPath();
  ctx.arc(hd.px, hd.py, headR, 0, Math.PI * 2);
  ctx.fillStyle = isLightBg(bg) ? '#ffffff' : '#161a21';
  ctx.fill();
  ctx.stroke();

  if (char.hasHat) {
    ctx.save();
    ctx.fillStyle = char.color;
    ctx.fillRect(hd.px - headR * 1.15, hd.py - headR * 0.92, headR * 2.3, stroke * 1.2);
    ctx.fillRect(hd.px - headR * 0.72, hd.py - headR * 1.6, headR * 1.44, headR * 0.72);
    ctx.restore();
  }

  // Facial expressions
  const eyeOffX = headR * 0.34;
  const eyeOffY = -headR * 0.14;
  const eyeShift = dir * headR * 0.1;
  ctx.fillStyle = char.color;
  ctx.beginPath();
  ctx.arc(hd.px - eyeOffX + eyeShift, hd.py + eyeOffY, Math.max(1.5, stroke * 0.55), 0, Math.PI * 2);
  ctx.arc(hd.px + eyeOffX + eyeShift, hd.py + eyeOffY, Math.max(1.5, stroke * 0.55), 0, Math.PI * 2);
  ctx.fill();

  ctx.lineWidth = Math.max(1.5, stroke * 0.65);
  const mouthY = hd.py + headR * 0.36;
  const mouthX = hd.px + eyeShift;

  if (char.expression === 'worried' || char.expression === 'sad') {
    // Tilted brows
    ctx.beginPath();
    ctx.moveTo(hd.px - eyeOffX - headR * 0.2, hd.py - headR * 0.42);
    ctx.lineTo(hd.px - eyeOffX + headR * 0.2, hd.py - headR * 0.52);
    ctx.moveTo(hd.px + eyeOffX - headR * 0.2, hd.py - headR * 0.52);
    ctx.lineTo(hd.px + eyeOffX + headR * 0.2, hd.py - headR * 0.42);
    ctx.stroke();

    // Wavy or downturned mouth
    ctx.beginPath();
    ctx.arc(mouthX, mouthY + headR * 0.22, headR * 0.28, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
  } else if (char.expression === 'happy') {
    ctx.beginPath();
    ctx.arc(mouthX, mouthY - headR * 0.08, headR * 0.3, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
  } else if (char.expression === 'surprised') {
    ctx.beginPath();
    ctx.arc(mouthX, mouthY + headR * 0.05, headR * 0.16, 0, Math.PI * 2);
    ctx.stroke();
  } else if (char.expression === 'determined') {
    ctx.beginPath();
    ctx.moveTo(hd.px - eyeOffX - headR * 0.18, hd.py - headR * 0.48);
    ctx.lineTo(hd.px - eyeOffX + headR * 0.2, hd.py - headR * 0.36);
    ctx.moveTo(hd.px + eyeOffX + headR * 0.18, hd.py - headR * 0.48);
    ctx.lineTo(hd.px + eyeOffX - headR * 0.2, hd.py - headR * 0.36);
    ctx.moveTo(mouthX - headR * 0.24, mouthY);
    ctx.lineTo(mouthX + headR * 0.24, mouthY);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(mouthX - headR * 0.22, mouthY);
    ctx.lineTo(mouthX + headR * 0.22, mouthY);
    ctx.stroke();
  }

  // Optional character speech bubble
  if (char.speechText && char.speechText.trim()) {
    const fontSize = Math.max(12, Math.round(Math.min(W, H) * 0.025));
    ctx.font = `700 ${fontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
    const txt = char.speechText.trim();
    const tw = ctx.measureText(txt).width;
    const bw = tw + fontSize * 1.3;
    const bh = fontSize * 1.9;
    const bx = Math.max(12, Math.min(W - bw - 12, hd.px - bw / 2 + dir * headR * 0.6));
    const by = Math.max(12, hd.py - headR * 2.5 - bh);

    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = Math.max(2, stroke * 0.55);
    drawRoundedRect(ctx, bx, by, bw, bh, bh * 0.35);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(txt, bx + bw / 2, by + bh / 2);
  }

  ctx.restore();
}

function drawStickmanProp(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  prop: StickmanPropItem,
  clipTimeSec: number,
  kProgress: number,
  bg: MotionBackgroundKind
) {
  const s = Math.min(W, H) * 0.12 * Math.max(0.4, Math.min(2.2, prop.scale));
  const px = prop.x * W;
  const py = prop.y * H;
  const darkText = isLightBg(bg) ? '#0f172a' : '#f8fafc';
  const strokeW = Math.max(2, Math.min(W, H) * 0.0045);

  ctx.save();
  ctx.translate(px, py);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = strokeW;

  switch (prop.type) {
    case 'wallet': {
      ctx.fillStyle = '#7c2d12';
      ctx.strokeStyle = '#1e293b';
      drawRoundedRect(ctx, -s * 0.55, -s * 0.35, s * 1.1, s * 0.72, s * 0.14);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#9a3412';
      drawRoundedRect(ctx, s * 0.05, -s * 0.15, s * 0.52, s * 0.32, s * 0.1);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.arc(s * 0.22, 0, s * 0.07, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'money_flying': {
      for (let i = 0; i < 4; i++) {
        const phase = (clipTimeSec * 0.7 + i * 0.24) % 1;
        const bx = -s * 0.2 + phase * s * 0.9 + Math.sin(clipTimeSec * 4 + i) * s * 0.12;
        const by = s * 0.35 - phase * s * 1.15;
        const alpha = Math.sin(Math.PI * phase);
        ctx.save();
        ctx.translate(bx, by);
        ctx.rotate(Math.sin(clipTimeSec * 5 + i * 2) * 0.45);
        ctx.globalAlpha *= Math.max(0.15, alpha);
        ctx.fillStyle = '#22c55e';
        ctx.strokeStyle = '#14532d';
        drawRoundedRect(ctx, -s * 0.3, -s * 0.16, s * 0.6, s * 0.32, 3);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#dcfce7';
        ctx.font = `800 ${Math.max(10, Math.round(s * 0.22))}px "Plus Jakarta Sans", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('$', 0, 1);
        ctx.restore();
      }
      break;
    }
    case 'chart_falling':
    case 'chart_rising': {
      const falling = prop.type === 'chart_falling';
      const bw = s * 1.65;
      const bh = s * 1.15;
      ctx.fillStyle = isLightBg(bg) ? '#ffffff' : '#1a202c';
      ctx.strokeStyle = isLightBg(bg) ? '#334155' : '#64748b';
      drawRoundedRect(ctx, -bw / 2, -bh / 2, bw, bh, 8);
      ctx.fill();
      ctx.stroke();

      // Grid lines
      ctx.strokeStyle = isLightBg(bg) ? 'rgba(51,65,85,0.16)' : 'rgba(148,163,184,0.2)';
      ctx.lineWidth = 1;
      for (let g = 1; g < 3; g++) {
        const gy = -bh / 2 + (bh * g) / 3;
        ctx.beginPath();
        ctx.moveTo(-bw * 0.42, gy);
        ctx.lineTo(bw * 0.42, gy);
        ctx.stroke();
      }

      const pts = falling
        ? [
            { x: -0.38, y: -0.26 },
            { x: -0.14, y: -0.12 },
            { x: 0.08, y: 0.05 },
            { x: 0.36, y: 0.3 },
          ]
        : [
            { x: -0.38, y: 0.3 },
            { x: -0.14, y: 0.14 },
            { x: 0.08, y: -0.06 },
            { x: 0.36, y: -0.28 },
          ];

      const anim = Math.min(1, kProgress * 1.45);
      const count = Math.max(2, Math.ceil(anim * pts.length));
      ctx.strokeStyle = falling ? '#ef4444' : '#22c55e';
      ctx.lineWidth = strokeW * 1.3;
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        const x = pts[i].x * bw;
        const y = pts[i].y * bh;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      const last = pts[count - 1];
      ctx.fillStyle = falling ? '#ef4444' : '#22c55e';
      ctx.beginPath();
      ctx.arc(last.x * bw, last.y * bh, strokeW * 1.4, 0, Math.PI * 2);
      ctx.fill();

      if (prop.label) {
        ctx.fillStyle = darkText;
        ctx.font = `700 ${Math.max(10, Math.round(s * 0.2))}px "Plus Jakarta Sans", sans-serif`;
        ctx.textAlign = 'left';
        ctx.fillText(prop.label, -bw * 0.42, -bh * 0.32);
      }
      break;
    }
    case 'laptop': {
      ctx.fillStyle = '#475569';
      ctx.strokeStyle = '#0f172a';
      ctx.beginPath();
      ctx.rect(-s * 0.45, -s * 0.4, s * 0.9, s * 0.55);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(-s * 0.39, -s * 0.34, s * 0.78, s * 0.43);
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(-s * 0.55, s * 0.15, s * 1.1, s * 0.1);
      break;
    }
    case 'briefcase': {
      ctx.fillStyle = '#78350f';
      ctx.strokeStyle = '#1e293b';
      drawRoundedRect(ctx, -s * 0.5, -s * 0.3, s, s * 0.65, 6);
      ctx.fill();
      ctx.stroke();
      ctx.strokeRect(-s * 0.2, -s * 0.46, s * 0.4, s * 0.16);
      break;
    }
    case 'lightbulb': {
      const pulse = 0.7 + 0.3 * Math.sin(clipTimeSec * 5);
      ctx.fillStyle = `rgba(250, 204, 21, ${(0.25 * pulse).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(0, -s * 0.1, s * 0.62, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#facc15';
      ctx.strokeStyle = '#854d0e';
      ctx.beginPath();
      ctx.arc(0, -s * 0.1, s * 0.34, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(-s * 0.16, s * 0.24, s * 0.32, s * 0.18);
      break;
    }
    case 'clock': {
      ctx.fillStyle = '#f8fafc';
      ctx.strokeStyle = '#1e293b';
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.45, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      const ang = clipTimeSec * 2.5;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(ang) * s * 0.32, Math.sin(ang) * s * 0.32);
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(ang * 0.25) * s * 0.22, Math.sin(ang * 0.25) * s * 0.22);
      ctx.stroke();
      break;
    }
    case 'megaphone': {
      ctx.fillStyle = '#f97316';
      ctx.strokeStyle = '#1e293b';
      ctx.beginPath();
      ctx.moveTo(-s * 0.35, -s * 0.12);
      ctx.lineTo(s * 0.45, -s * 0.36);
      ctx.lineTo(s * 0.45, s * 0.36);
      ctx.lineTo(-s * 0.35, s * 0.12);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'magnifying_glass': {
      ctx.strokeStyle = '#1e293b';
      ctx.fillStyle = 'rgba(186,230,253,0.45)';
      ctx.beginPath();
      ctx.arc(-s * 0.1, -s * 0.1, s * 0.34, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(s * 0.15, s * 0.15);
      ctx.lineTo(s * 0.48, s * 0.48);
      ctx.stroke();
      break;
    }
    case 'contract': {
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#334155';
      drawRoundedRect(ctx, -s * 0.38, -s * 0.5, s * 0.76, s, 4);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#94a3b8';
      for (let i = -2; i <= 2; i++) {
        ctx.beginPath();
        ctx.moveTo(-s * 0.24, i * s * 0.15);
        ctx.lineTo(s * 0.24, i * s * 0.15);
        ctx.stroke();
      }
      break;
    }
    case 'shield': {
      ctx.fillStyle = '#2563eb';
      ctx.strokeStyle = '#f8fafc';
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.48);
      ctx.lineTo(s * 0.4, -s * 0.3);
      ctx.lineTo(s * 0.32, s * 0.22);
      ctx.lineTo(0, s * 0.5);
      ctx.lineTo(-s * 0.32, s * 0.22);
      ctx.lineTo(-s * 0.4, -s * 0.3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    }
  }

  ctx.restore();
}

function drawChartGraphic(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  clip: MotionGraphicClip,
  animP: number
) {
  const cfg = clip.chart;
  if (!cfg) return;
  drawBackgroundLayer(ctx, W, H, cfg.background);

  const cardW = W * 0.76;
  const cardH = H * 0.68;
  const x0 = (W - cardW) / 2;
  const y0 = (H - cardH) / 2;
  const light = isLightBg(cfg.background);

  ctx.save();
  ctx.fillStyle = light ? 'rgba(255,255,255,0.92)' : 'rgba(18,22,30,0.9)';
  ctx.strokeStyle = light ? 'rgba(15,23,42,0.16)' : 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, x0, y0, cardW, cardH, 14);
  ctx.fill();
  ctx.stroke();

  const titleSize = Math.max(16, Math.round(H * 0.045));
  ctx.fillStyle = light ? '#0f172a' : '#f8fafc';
  ctx.font = `700 ${titleSize}px "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(cfg.heading || 'Chart', x0 + cardW * 0.06, y0 + cardH * 0.07);

  const items = cfg.items.length ? cfg.items : [{ label: 'Data', value: 50 }];
  const maxVal = Math.max(1, ...items.map((it) => Math.abs(it.value)));

  const plotX = x0 + cardW * 0.08;
  const plotY = y0 + cardH * 0.25;
  const plotW = cardW * 0.84;
  const plotH = cardH * 0.56;

  // Baseline & grid
  ctx.strokeStyle = light ? 'rgba(15,23,42,0.12)' : 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 1;
  for (let g = 0; g <= 3; g++) {
    const gy = plotY + (plotH * g) / 3;
    ctx.beginPath();
    ctx.moveTo(plotX, gy);
    ctx.lineTo(plotX + plotW, gy);
    ctx.stroke();
  }

  const labelFont = Math.max(11, Math.round(H * 0.026));
  if (cfg.variant === 'line') {
    const stepX = items.length > 1 ? plotW / (items.length - 1) : plotW / 2;
    const pts = items.map((it, idx) => ({
      x: items.length === 1 ? plotX + plotW / 2 : plotX + idx * stepX,
      y: plotY + plotH - (Math.max(0, it.value) / maxVal) * plotH * 0.9,
      val: it.value,
      label: it.label,
    }));

    const showCount = Math.max(1, Math.ceil(animP * pts.length));
    ctx.strokeStyle = cfg.accentColor;
    ctx.lineWidth = Math.max(3, H * 0.007);
    ctx.beginPath();
    pts.slice(0, showCount).forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.stroke();

    pts.slice(0, showCount).forEach((p) => {
      ctx.fillStyle = cfg.accentColor;
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(4, H * 0.01), 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = light ? '#0f172a' : '#f8fafc';
      ctx.font = `700 ${labelFont}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(`${p.val}${cfg.unit}`, p.x, p.y - 8);
    });

    pts.forEach((p) => {
      ctx.fillStyle = light ? '#475569' : '#94a3b8';
      ctx.font = `600 ${labelFont}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(p.label, p.x, plotY + plotH + 10);
    });
  } else {
    const slotW = plotW / items.length;
    const barW = Math.min(slotW * 0.56, W * 0.11);
    items.forEach((it, idx) => {
      const targetH = (Math.max(0, it.value) / maxVal) * plotH * 0.9;
      const curH = targetH * animP;
      const bx = plotX + idx * slotW + (slotW - barW) / 2;
      const by = plotY + plotH - curH;

      ctx.fillStyle = cfg.accentColor;
      drawRoundedRect(ctx, bx, by, barW, curH, 6);
      ctx.fill();

      ctx.fillStyle = light ? '#0f172a' : '#f8fafc';
      ctx.font = `700 ${labelFont}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(`${Math.round(it.value * animP)}${cfg.unit}`, bx + barW / 2, by - 6);

      ctx.fillStyle = light ? '#475569' : '#94a3b8';
      ctx.font = `600 ${labelFont}px "Plus Jakarta Sans", sans-serif`;
      ctx.textBaseline = 'top';
      ctx.fillText(it.label, bx + barW / 2, plotY + plotH + 10);
    });
  }

  if (clip.unverified) {
    ctx.fillStyle = light ? '#b45309' : '#fbbf24';
    ctx.font = `600 ${Math.max(10, Math.round(H * 0.02))}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText('* Illustrative / unverified data', x0 + cardW - cardW * 0.04, y0 + cardH - 12);
  }
  ctx.restore();
}

function drawCounterGraphic(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  clip: MotionGraphicClip,
  animP: number
) {
  const cfg = clip.counter;
  if (!cfg) return;
  drawBackgroundLayer(ctx, W, H, cfg.background);

  const light = isLightBg(cfg.background);
  const val = cfg.startValue + (cfg.endValue - cfg.startValue) * animP;
  const formatted = val.toLocaleString(undefined, {
    minimumFractionDigits: cfg.decimals,
    maximumFractionDigits: cfg.decimals,
  });

  const boxW = W * 0.68;
  const boxH = H * 0.44;
  const bx = (W - boxW) / 2;
  const by = (H - boxH) / 2;

  ctx.save();
  if (cfg.background === 'transparent') {
    ctx.fillStyle = 'rgba(13,15,19,0.84)';
    ctx.strokeStyle = cfg.accentColor;
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, bx, by, boxW, boxH, 16);
    ctx.fill();
    ctx.stroke();
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = light ? '#475569' : '#94a3b8';
  ctx.font = `700 ${Math.max(15, Math.round(H * 0.038))}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillText(cfg.heading, W / 2, H * 0.37);

  ctx.fillStyle = cfg.accentColor;
  ctx.font = `800 ${Math.max(36, Math.round(H * 0.14))}px "JetBrains Mono", monospace`;
  ctx.fillText(`${cfg.prefix}${formatted}${cfg.suffix}`, W / 2, H * 0.51);

  if (cfg.subtext) {
    ctx.fillStyle = light ? '#334155' : '#cbd5e1';
    ctx.font = `500 ${Math.max(13, Math.round(H * 0.03))}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(cfg.subtext, W / 2, H * 0.64);
  }

  if (clip.unverified) {
    ctx.fillStyle = '#fbbf24';
    ctx.font = `600 ${Math.max(10, Math.round(H * 0.02))}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText('* Unverified figure — confirm data', W / 2, by + boxH - 16);
  }
  ctx.restore();
}

function drawMapRouteGraphic(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  clip: MotionGraphicClip,
  animP: number
) {
  const cfg = clip.mapRoute;
  if (!cfg) return;
  drawBackgroundLayer(ctx, W, H, cfg.background);

  const cardW = W * 0.82;
  const cardH = H * 0.72;
  const x0 = (W - cardW) / 2;
  const y0 = (H - cardH) / 2;
  const light = isLightBg(cfg.background);

  ctx.save();
  ctx.fillStyle = light ? 'rgba(255,255,255,0.9)' : 'rgba(13,22,38,0.88)';
  ctx.strokeStyle = light ? 'rgba(15,23,42,0.18)' : 'rgba(56,189,248,0.35)';
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, x0, y0, cardW, cardH, 14);
  ctx.fill();
  ctx.stroke();

  // Schematic coordinate grid (explicitly avoids inventing political borders)
  ctx.strokeStyle = light ? 'rgba(15,23,42,0.08)' : 'rgba(125,211,252,0.12)';
  ctx.lineWidth = 1;
  for (let gx = 1; gx < 6; gx++) {
    const px = x0 + (cardW * gx) / 6;
    ctx.beginPath();
    ctx.moveTo(px, y0 + cardH * 0.16);
    ctx.lineTo(px, y0 + cardH * 0.88);
    ctx.stroke();
  }
  for (let gy = 1; gy < 4; gy++) {
    const py = y0 + (cardH * (0.16 + (0.72 * gy) / 4));
    ctx.beginPath();
    ctx.moveTo(x0 + cardW * 0.05, py);
    ctx.lineTo(x0 + cardW * 0.95, py);
    ctx.stroke();
  }

  ctx.fillStyle = light ? '#0f172a' : '#f8fafc';
  ctx.font = `700 ${Math.max(16, Math.round(H * 0.042))}px "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(cfg.heading || 'Schematic Route', x0 + cardW * 0.05, y0 + cardH * 0.05);

  const wps = cfg.waypoints.map((w) => ({
    px: x0 + Math.max(0.08, Math.min(0.92, w.x)) * cardW,
    py: y0 + Math.max(0.22, Math.min(0.84, w.y)) * cardH,
    label: w.label,
  }));

  if (wps.length >= 2) {
    ctx.strokeStyle = cfg.accentColor;
    ctx.lineWidth = Math.max(3, H * 0.006);
    ctx.setLineDash([10, 7]);
    const totalSegs = wps.length - 1;
    const progSegs = animP * totalSegs;

    ctx.beginPath();
    ctx.moveTo(wps[0].px, wps[0].py);
    let headX = wps[0].px;
    let headY = wps[0].py;

    for (let i = 0; i < totalSegs; i++) {
      const a = wps[i];
      const b = wps[i + 1];
      if (progSegs >= i + 1) {
        ctx.lineTo(b.px, b.py);
        headX = b.px;
        headY = b.py;
      } else if (progSegs > i) {
        const f = progSegs - i;
        headX = a.px + (b.px - a.px) * f;
        headY = a.py + (b.py - a.py) * f;
        ctx.lineTo(headX, headY);
        break;
      }
    }
    ctx.stroke();
    ctx.setLineDash([]);

    // Moving pulse pin
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(headX, headY, Math.max(6, H * 0.012), 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = cfg.accentColor;
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  const lblFont = Math.max(11, Math.round(H * 0.025));
  wps.forEach((wp, idx) => {
    ctx.fillStyle = idx === 0 || animP >= idx / Math.max(1, wps.length - 1) ? cfg.accentColor : '#64748b';
    ctx.beginPath();
    ctx.arc(wp.px, wp.py, Math.max(5, H * 0.011), 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = light ? '#0f172a' : '#f8fafc';
    ctx.font = `700 ${lblFont}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(wp.label, wp.px, wp.py - 10);
  });

  const noteText = clip.unverified
    ? `${cfg.note || 'Schematic diagram'} · * Unverified / no borders drawn`
    : cfg.note || 'Schematic route diagram';
  ctx.fillStyle = light ? '#475569' : '#94a3b8';
  ctx.font = `500 ${Math.max(10, Math.round(H * 0.02))}px "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.fillText(noteText, x0 + cardW - cardW * 0.04, y0 + cardH - 12);
  ctx.restore();
}

function drawTimelineBarGraphic(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  clip: MotionGraphicClip,
  animP: number
) {
  const cfg = clip.timelineBar;
  if (!cfg) return;
  drawBackgroundLayer(ctx, W, H, cfg.background);

  const cardW = W * 0.84;
  const cardH = H * 0.56;
  const x0 = (W - cardW) / 2;
  const y0 = (H - cardH) / 2;
  const light = isLightBg(cfg.background);

  ctx.save();
  ctx.fillStyle = light ? 'rgba(255,255,255,0.92)' : 'rgba(18,22,30,0.9)';
  ctx.strokeStyle = light ? 'rgba(15,23,42,0.16)' : 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, x0, y0, cardW, cardH, 14);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = light ? '#0f172a' : '#f8fafc';
  ctx.font = `700 ${Math.max(16, Math.round(H * 0.042))}px "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(cfg.heading, x0 + cardW * 0.05, y0 + cardH * 0.1);

  const lineY = y0 + cardH * 0.56;
  const leftX = x0 + cardW * 0.1;
  const rightX = x0 + cardW * 0.9;
  ctx.strokeStyle = light ? 'rgba(15,23,42,0.2)' : 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(leftX, lineY);
  ctx.lineTo(rightX, lineY);
  ctx.stroke();

  ctx.strokeStyle = cfg.accentColor;
  ctx.beginPath();
  ctx.moveTo(leftX, lineY);
  ctx.lineTo(leftX + (rightX - leftX) * animP, lineY);
  ctx.stroke();

  const evs = cfg.events.length ? cfg.events : [{ dateLabel: 'Date', label: 'Milestone' }];
  evs.forEach((ev, idx) => {
    const frac = evs.length === 1 ? 0.5 : idx / (evs.length - 1);
    const ex = leftX + (rightX - leftX) * frac;
    const active = animP >= frac * 0.9;
    ctx.fillStyle = active ? cfg.accentColor : '#64748b';
    ctx.beginPath();
    ctx.arc(ex, lineY, Math.max(7, H * 0.014), 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = cfg.accentColor;
    ctx.font = `700 ${Math.max(12, Math.round(H * 0.028))}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(ev.dateLabel, ex, lineY - 14);

    ctx.fillStyle = light ? '#0f172a' : '#f8fafc';
    ctx.font = `600 ${Math.max(12, Math.round(H * 0.026))}px "Plus Jakarta Sans", sans-serif`;
    ctx.textBaseline = 'top';
    ctx.fillText(ev.label, ex, lineY + 14);
  });

  if (clip.unverified) {
    ctx.fillStyle = '#fbbf24';
    ctx.font = `600 ${Math.max(10, Math.round(H * 0.02))}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText('* Unverified placeholder dates — update before export', x0 + cardW - 18, y0 + cardH - 12);
  }
  ctx.restore();
}

function drawLowerThirdGraphic(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  clip: MotionGraphicClip,
  animP: number
) {
  const cfg = clip.lowerThird;
  if (!cfg) return;
  const h = H * 0.14;
  const y = H * 0.78;
  const headSz = Math.max(16, Math.round(H * 0.038));
  const subSz = Math.max(12, Math.round(H * 0.025));

  ctx.save();
  ctx.font = `700 ${headSz}px "Plus Jakarta Sans", sans-serif`;
  const w1 = ctx.measureText(cfg.headline).width;
  ctx.font = `500 ${subSz}px "Plus Jakarta Sans", sans-serif`;
  const w2 = ctx.measureText(cfg.subheadline).width;
  const boxW = Math.min(W * 0.72, Math.max(W * 0.28, Math.max(w1, w2) + W * 0.08));
  const marginX = W * 0.05;
  const slideOffset = (1 - animP) * W * 0.06;
  const x =
    cfg.align === 'right'
      ? W - marginX - boxW + slideOffset
      : marginX - slideOffset;

  ctx.fillStyle = 'rgba(13, 15, 19, 0.88)';
  drawRoundedRect(ctx, x, y, boxW, h, 8);
  ctx.fill();

  // Accent bar
  const barW = Math.max(5, W * 0.006);
  ctx.fillStyle = cfg.accentColor;
  if (cfg.align === 'right') {
    ctx.fillRect(x + boxW - barW, y, barW, h);
  } else {
    ctx.fillRect(x, y, barW, h);
  }

  ctx.textAlign = cfg.align === 'right' ? 'right' : 'left';
  ctx.textBaseline = 'middle';
  const textX = cfg.align === 'right' ? x + boxW - barW - W * 0.02 : x + barW + W * 0.02;

  ctx.fillStyle = '#ffffff';
  ctx.font = `700 ${headSz}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillText(cfg.headline, textX, y + h * 0.36);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = `500 ${subSz}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillText(cfg.subheadline, textX, y + h * 0.7);
  ctx.restore();
}

function drawChapterTitleGraphic(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  clip: MotionGraphicClip,
  animP: number
) {
  const cfg = clip.chapterTitle;
  if (!cfg) return;
  drawBackgroundLayer(ctx, W, H, cfg.background);
  const light = isLightBg(cfg.background);

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.fillStyle = cfg.accentColor;
  ctx.font = `700 ${Math.max(12, Math.round(H * 0.03))}px "JetBrains Mono", monospace`;
  ctx.fillText(cfg.kicker, W / 2, H * 0.37);

  ctx.fillStyle = light ? '#0f172a' : '#f8fafc';
  ctx.font = `800 ${Math.max(24, Math.round(H * 0.085))}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillText(cfg.heading, W / 2, H * 0.49);

  // Expanding accent rule
  const ruleW = W * 0.24 * animP;
  ctx.fillStyle = cfg.accentColor;
  ctx.fillRect(W / 2 - ruleW / 2, H * 0.57, ruleW, Math.max(3, H * 0.005));

  if (cfg.subtitle) {
    ctx.fillStyle = light ? '#475569' : '#94a3b8';
    ctx.font = `500 ${Math.max(14, Math.round(H * 0.034))}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(cfg.subtitle, W / 2, H * 0.65);
  }
  ctx.restore();
}

function drawArrowLabelGraphic(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  clip: MotionGraphicClip,
  animP: number
) {
  const cfg = clip.arrowLabel;
  if (!cfg) return;
  const x1 = cfg.fromX * W;
  const y1 = cfg.fromY * H;
  const x2 = cfg.toX * W;
  const y2 = cfg.toY * H;
  const cx = (x1 + x2) / 2;
  const cy = Math.min(y1, y2) - H * 0.08;

  const curX = (1 - animP) * (1 - animP) * x1 + 2 * (1 - animP) * animP * cx + animP * animP * x2;
  const curY = (1 - animP) * (1 - animP) * y1 + 2 * (1 - animP) * animP * cy + animP * animP * y2;

  ctx.save();
  ctx.strokeStyle = cfg.color;
  ctx.fillStyle = cfg.color;
  ctx.lineWidth = Math.max(2, cfg.strokeWidth * (Math.min(W, H) / 720));
  ctx.lineCap = 'round';

  // Sample quadratic curve up to animP
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  const steps = 20;
  for (let i = 1; i <= steps; i++) {
    const t = (i / steps) * animP;
    const px = (1 - t) * (1 - t) * x1 + 2 * (1 - t) * t * cx + t * t * x2;
    const py = (1 - t) * (1 - t) * y1 + 2 * (1 - t) * t * cy + t * t * y2;
    ctx.lineTo(px, py);
  }
  ctx.stroke();

  if (animP > 0.12) {
    const dx = curX - cx;
    const dy = curY - cy;
    const ang = Math.atan2(dy, dx);
    const headLen = Math.max(10, Math.min(W, H) * 0.025);
    ctx.beginPath();
    ctx.moveTo(curX, curY);
    ctx.lineTo(curX - headLen * Math.cos(ang - Math.PI / 6), curY - headLen * Math.sin(ang - Math.PI / 6));
    ctx.lineTo(curX - headLen * Math.cos(ang + Math.PI / 6), curY - headLen * Math.sin(ang + Math.PI / 6));
    ctx.closePath();
    ctx.fill();
  }

  if (cfg.label) {
    const fontSz = Math.max(14, Math.round(H * 0.032));
    ctx.font = `700 ${fontSz}px "Plus Jakarta Sans", sans-serif`;
    const tw = ctx.measureText(cfg.label).width;
    const bw = tw + fontSz * 1.1;
    const bh = fontSz * 1.75;
    const bx = Math.max(10, Math.min(W - bw - 10, x1 - bw / 2));
    const by = Math.max(10, y1 - bh - 10);
    ctx.fillStyle = 'rgba(13,15,19,0.88)';
    ctx.strokeStyle = cfg.color;
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, bx, by, bw, bh, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(cfg.label, bx + bw / 2, by + bh / 2);
  }
  ctx.restore();
}

export function drawMotionGraphicsFrame(params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  timeMs: number;
  clips: MotionGraphicClip[];
}): void {
  const { ctx, width: W, height: H, timeMs, clips } = params;
  if (!clips.length) return;

  const active = clips.filter((c) => timeMs >= c.startMs && timeMs < c.endMs);
  for (const clip of active) {
    const durMs = Math.max(1, clip.endMs - clip.startMs);
    const localMs = Math.max(0, timeMs - clip.startMs);
    const animDur = Math.min(350, durMs * 0.25);

    const enterT = animDur > 0 ? Math.min(1, localMs / animDur) : 1;
    const exitT = animDur > 0 ? Math.min(1, (clip.endMs - timeMs) / animDur) : 1;

    const resolveAnimAlpha = (kind: MotionAnimKind, prog: number) =>
      kind === 'none' ? 1 : easeOutCubic(prog);

    const alpha =
      Math.max(0, Math.min(1, clip.opacity)) *
      Math.min(resolveAnimAlpha(clip.enterAnim, enterT), resolveAnimAlpha(clip.exitAnim, exitT));
    if (alpha <= 0.01) continue;

    let animScale = 1;
    let animDy = 0;
    if (clip.enterAnim === 'pop' && enterT < 1) {
      animScale = 0.85 + 0.15 * easeOutCubic(enterT);
    } else if (clip.enterAnim === 'slideUp' && enterT < 1) {
      animDy = (1 - easeOutCubic(enterT)) * H * 0.06;
    }

    const drawProgress = easeOutCubic(Math.min(1, localMs / Math.max(400, durMs * 0.65)));

    ctx.save();
    ctx.globalAlpha = alpha;
    if (animScale !== 1 || animDy !== 0) {
      ctx.translate(W / 2, H / 2 + animDy);
      ctx.scale(animScale, animScale);
      ctx.translate(-W / 2, -H / 2);
    }

    if (clip.kind === 'stickman' && clip.stickman) {
      const sc = clip.stickman;
      drawBackgroundLayer(ctx, W, H, sc.background);
      const camProg = localMs / durMs;
      ctx.save();
      if (sc.cameraMove === 'zoomIn') {
        const z = 1 + 0.12 * camProg;
        ctx.translate(W / 2, H / 2);
        ctx.scale(z, z);
        ctx.translate(-W / 2, -H / 2);
      } else if (sc.cameraMove === 'zoomOut') {
        const z = 1.12 - 0.12 * camProg;
        ctx.translate(W / 2, H / 2);
        ctx.scale(z, z);
        ctx.translate(-W / 2, -H / 2);
      } else if (sc.cameraMove === 'panLeft') {
        ctx.translate(W * (0.04 - 0.08 * camProg), 0);
      } else if (sc.cameraMove === 'panRight') {
        ctx.translate(W * (-0.04 + 0.08 * camProg), 0);
      }

      const tSec = localMs / 1000;
      for (const prop of sc.props) {
        drawStickmanProp(ctx, W, H, prop, tSec, localMs / durMs, sc.background);
      }
      for (const char of sc.characters) {
        drawStickmanCharacter(ctx, W, H, char, tSec, sc.background);
      }
      ctx.restore();
    } else if (clip.kind === 'chart') {
      drawChartGraphic(ctx, W, H, clip, drawProgress);
    } else if (clip.kind === 'counter') {
      drawCounterGraphic(ctx, W, H, clip, drawProgress);
    } else if (clip.kind === 'mapRoute') {
      drawMapRouteGraphic(ctx, W, H, clip, drawProgress);
    } else if (clip.kind === 'timelineBar') {
      drawTimelineBarGraphic(ctx, W, H, clip, drawProgress);
    } else if (clip.kind === 'lowerThird') {
      drawLowerThirdGraphic(ctx, W, H, clip, easeOutCubic(enterT));
    } else if (clip.kind === 'chapterTitle') {
      drawChapterTitleGraphic(ctx, W, H, clip, drawProgress);
    } else if (clip.kind === 'arrowLabel') {
      drawArrowLabelGraphic(ctx, W, H, clip, drawProgress);
    }

    ctx.restore();
  }
}
