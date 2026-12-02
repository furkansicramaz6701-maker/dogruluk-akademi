import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Film,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import {
  BookletCode,
  BookletDistributionPattern,
  GradeProfile,
  PenaltyDivisor,
} from '../types/academy';
import { triggerDownload } from '../utils/pdfAndZip';
import { normalizeTurkishSlug } from '../utils/downloadHelpers';
import {
  buildOmrAnalysisDemoTimeline,
  computeOmrDemoVideoFrame,
  OmrDemoTimeline,
} from '../utils/omrDemoVideo';

interface OmrAnalysisVideoModalProps {
  open: boolean;
  onClose: () => void;
  institutionName: string;
  examTitle: string;
  studentName?: string;
  studentNumber?: string;
  classroom?: string;
  bookletCode: BookletCode;
  bookletNumber?: string;
  bookletPattern: BookletDistributionPattern;
  gradeProfile: GradeProfile;
  penaltyDivisor: PenaltyDivisor;
  answerKeyRaw?: string;
  studentAnswersRaw?: string;
  subjectNamesByIndex?: string[];
}

const CANVAS_W = 960;
const CANVAS_H = 540;
const BASE_DURATION_MS = 12000;

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawOmrDemoCanvas(
  ctx: CanvasRenderingContext2D,
  timeline: OmrDemoTimeline,
  progress01: number
) {
  const frame = computeOmrDemoVideoFrame(timeline, progress01);
  const { sceneIndex, scene, scannedCount, activeQuestionIndex, running } = frame;

  // Background gradient
  const bg = ctx.createLinearGradient(0, 0, CANVAS_W, CANVAS_H);
  bg.addColorStop(0, '#0f172a');
  bg.addColorStop(1, '#1e293b');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  // Subtle ambient grid lines
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
  ctx.lineWidth = 1;
  for (let gx = 40; gx < CANVAS_W; gx += 40) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, CANVAS_H);
    ctx.stroke();
  }
  for (let gy = 40; gy < CANVAS_H; gy += 40) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(CANVAS_W, gy);
    ctx.stroke();
  }

  // Top Banner Bar
  drawRoundedRect(ctx, 20, 16, CANVAS_W - 40, 56, 12);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.fillStyle = '#38bdf8';
  ctx.font = '700 11px system-ui, -apple-system, sans-serif';
  ctx.fillText('OPTİK CEVAP KAĞIDI & CEVAP ANAHTARI ANALİZ SİMÜLASYONU', 36, 36);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 15px system-ui, -apple-system, sans-serif';
  const titleStr = `${timeline.institutionName} · ${timeline.examTitle}`.slice(0, 52);
  ctx.fillText(titleStr, 36, 58);

  // Top-right Scene & Booklet Badges
  drawRoundedRect(ctx, CANVAS_W - 325, 26, 156, 36, 8);
  ctx.fillStyle = 'rgba(59, 130, 246, 0.2)';
  ctx.fill();
  ctx.strokeStyle = '#60a5fa';
  ctx.stroke();
  ctx.fillStyle = '#93c5fd';
  ctx.font = '700 10px system-ui, sans-serif';
  ctx.fillText('KİTAPÇIK TÜRÜ', CANVAS_W - 313, 40);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 12.5px monospace';
  const compactModeLabel =
    timeline.bookletPattern === 'A'
      ? 'Tek A'
      : timeline.bookletPattern === 'AB'
        ? 'A-B'
        : 'A-B-C-D';
  ctx.fillText(
    `${timeline.bookletCode} (${compactModeLabel})`,
    CANVAS_W - 313,
    56
  );

  drawRoundedRect(ctx, CANVAS_W - 159, 26, 124, 36, 8);
  ctx.fillStyle = '#0284c7';
  ctx.fill();
  ctx.fillStyle = '#e0f2fe';
  ctx.font = '700 10px system-ui, sans-serif';
  ctx.fillText(`SAHNE ${sceneIndex + 1} / 4`, CANVAS_W - 147, 40);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 12px system-ui, sans-serif';
  ctx.fillText(scene.shortLabel.replace(/^\d+\.\s*/, ''), CANVAS_W - 147, 56);

  // LEFT STAGE: Optical Answer Sheet (440px wide)
  const sheetX = 20;
  const sheetY = 84;
  const sheetW = 445;
  const sheetH = 408;

  drawRoundedRect(ctx, sheetX, sheetY, sheetW, sheetH, 14);
  ctx.fillStyle = '#fff5f7';
  ctx.fill();
  ctx.strokeStyle = '#f43f5e';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Sheet header strip
  drawRoundedRect(ctx, sheetX + 12, sheetY + 10, sheetW - 24, 54, 8);
  ctx.fillStyle = '#ffe4e6';
  ctx.fill();
  ctx.strokeStyle = '#fda4af';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#881337';
  ctx.font = '800 12px system-ui, sans-serif';
  ctx.fillText('OPTİK CEVAP FORMU', sheetX + 22, sheetY + 28);
  ctx.fillStyle = '#4c0519';
  ctx.font = '700 11px system-ui, sans-serif';
  ctx.fillText(
    `${timeline.studentName.slice(0, 26)} · ${timeline.classroom}`,
    sheetX + 22,
    sheetY + 45
  );
  ctx.font = '600 10px monospace';
  ctx.fillText(`No:${timeline.studentNumber}  KtpNo:${timeline.bookletNumber}`, sheetX + 22, sheetY + 58);

  // A B C D booklet bubbles on optical form top-right
  const allCodes: BookletCode[] = ['A', 'B', 'C', 'D'];
  allCodes.forEach((code, idx) => {
    const bx = sheetX + sheetW - 132 + idx * 28;
    const by = sheetY + 37;
    const isTarget = code === timeline.bookletCode;
    const lockAlpha = isTarget ? Math.min(1, 0.35 + frame.qrLockProgress01 * 0.65) : 0.9;

    ctx.beginPath();
    ctx.arc(bx, by, 10, 0, Math.PI * 2);
    ctx.fillStyle = isTarget ? `rgba(15, 23, 42, ${lockAlpha})` : '#ffffff';
    ctx.fill();
    ctx.lineWidth = isTarget ? 2 : 1.2;
    ctx.strokeStyle = isTarget ? '#2563eb' : '#e11d48';
    ctx.stroke();

    ctx.fillStyle = isTarget ? '#ffffff' : '#9f1239';
    ctx.font = '800 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(code, bx, by + 0.5);
  });
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  if (sceneIndex === 0) {
    // Highlight pulse around booklet lock
    ctx.strokeStyle = `rgba(37, 99, 235, ${0.4 + 0.6 * Math.sin(frame.qrLockProgress01 * Math.PI * 3)})`;
    ctx.lineWidth = 2.5;
    drawRoundedRect(ctx, sheetX + sheetW - 148, sheetY + 18, 122, 38, 8);
    ctx.stroke();
  }

  // Question Bubbles Grid (2 columns x 10 rows = up to 20 questions)
  const letters = timeline.optionCount === 4 ? ['A', 'B', 'C', 'D'] : ['A', 'B', 'C', 'D', 'E'];
  const gridTop = sheetY + 74;
  const colW = (sheetW - 36) / 2;
  const rowH = 31;

  timeline.questions.forEach((q, idx) => {
    const col = idx < 10 ? 0 : 1;
    const row = idx % 10;
    const rx = sheetX + 14 + col * (colW + 8);
    const ry = gridTop + row * rowH;
    const isScanned = idx < scannedCount;
    const isActive = idx === activeQuestionIndex && sceneIndex === 1;

    if (isActive) {
      drawRoundedRect(ctx, rx - 3, ry - 2, colW - 2, rowH - 3, 6);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
      ctx.fill();
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    } else if (isScanned) {
      drawRoundedRect(ctx, rx - 3, ry - 2, colW - 2, rowH - 3, 6);
      ctx.fillStyle =
        q.status === 'dogru'
          ? 'rgba(16, 185, 129, 0.14)'
          : q.status === 'yanlis'
            ? 'rgba(244, 63, 94, 0.14)'
            : 'rgba(100, 116, 139, 0.1)';
      ctx.fill();
    }

    // Question number
    ctx.fillStyle = '#881337';
    ctx.font = '700 11px monospace';
    ctx.fillText(String(q.number).padStart(2, '0'), rx + 2, ry + 17);

    // Bubbles
    letters.forEach((ltr, lIdx) => {
      const cx = rx + 34 + lIdx * 28;
      const cy = ry + 13;
      const isStudentMarked = q.studentAnswer === ltr;
      const isCorrectKey = q.correctAnswer === ltr;

      ctx.beginPath();
      ctx.arc(cx, cy, 9.5, 0, Math.PI * 2);

      if (isStudentMarked) {
        ctx.fillStyle = '#0f172a';
        ctx.fill();
      } else {
        ctx.fillStyle = '#ffffff';
        ctx.fill();
      }

      ctx.lineWidth = isScanned && isCorrectKey ? 2.2 : 1.1;
      if (isScanned && isCorrectKey) {
        ctx.strokeStyle = '#10b981';
      } else if (isScanned && isStudentMarked && q.status === 'yanlis') {
        ctx.strokeStyle = '#e11d48';
      } else {
        ctx.strokeStyle = '#fb7185';
      }
      ctx.stroke();

      ctx.fillStyle = isStudentMarked ? '#ffffff' : '#9f1239';
      ctx.font = '700 9.5px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(ltr, cx, cy + 0.5);
    });
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    // Right-most mini status tick when scanned
    if (isScanned) {
      const tickX = rx + colW - 22;
      const tickY = ry + 17;
      ctx.font = '800 11px system-ui, sans-serif';
      if (q.status === 'dogru') {
        ctx.fillStyle = '#059669';
        ctx.fillText('✓', tickX, tickY);
      } else if (q.status === 'yanlis') {
        ctx.fillStyle = '#e11d48';
        ctx.fillText('✕', tickX, tickY);
      } else {
        ctx.fillStyle = '#64748b';
        ctx.fillText('—', tickX, tickY);
      }
    }
  });

  // Animated laser scanner bar across active column during Scene 1
  if (sceneIndex === 1 && activeQuestionIndex >= 0) {
    const col = activeQuestionIndex < 10 ? 0 : 1;
    const row = activeQuestionIndex % 10;
    const beamX = sheetX + 12 + col * (colW + 8);
    const beamY = gridTop + row * rowH + 13;

    const beamGrad = ctx.createLinearGradient(beamX, beamY - 8, beamX, beamY + 8);
    beamGrad.addColorStop(0, 'rgba(14, 165, 233, 0)');
    beamGrad.addColorStop(0.5, 'rgba(14, 165, 233, 0.78)');
    beamGrad.addColorStop(1, 'rgba(14, 165, 233, 0)');
    ctx.fillStyle = beamGrad;
    ctx.fillRect(beamX, beamY - 8, colW - 6, 16);
  }

  // RIGHT STAGE: Answer Key Comparison & Scoring Engine
  const rightX = 480;
  const rightY = 84;
  const rightW = 460;
  const rightH = 408;

  drawRoundedRect(ctx, rightX, rightY, rightW, rightH, 14);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Key Lock Card
  drawRoundedRect(ctx, rightX + 14, rightY + 12, rightW - 28, 52, 10);
  ctx.fillStyle = sceneIndex === 0 ? 'rgba(37, 99, 235, 0.24)' : 'rgba(30, 41, 59, 0.9)';
  ctx.fill();
  ctx.strokeStyle = sceneIndex === 0 ? '#60a5fa' : 'rgba(148, 163, 184, 0.25)';
  ctx.stroke();

  ctx.fillStyle = '#93c5fd';
  ctx.font = '700 10.5px system-ui, sans-serif';
  ctx.fillText(
    `EŞLEŞEN ${timeline.bookletCode} KİTAPÇIĞI CEVAP ANAHTARI (${timeline.questions.length} ÖRNEK SORU)`,
    rightX + 26,
    rightY + 30
  );

  const keyPreview = timeline.questions.map((q) => q.correctAnswer).join(' ');
  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 12.5px monospace';
  ctx.fillText(keyPreview, rightX + 26, rightY + 50);

  // Answer Key vs Student Comparison Matrix (4 columns x 5 rows)
  const matrixTop = rightY + 76;
  const chipW = (rightW - 46) / 4;
  const chipH = 32;

  timeline.questions.forEach((q, idx) => {
    const col = idx % 4;
    const row = Math.floor(idx / 4);
    const cx = rightX + 14 + col * (chipW + 6);
    const cy = matrixTop + row * (chipH + 6);
    const isScanned = idx < scannedCount;
    const isActive = idx === activeQuestionIndex && sceneIndex === 1;

    drawRoundedRect(ctx, cx, cy, chipW, chipH, 7);
    if (!isScanned) {
      ctx.fillStyle = 'rgba(30, 41, 59, 0.75)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.2)';
    } else if (q.status === 'dogru') {
      ctx.fillStyle = 'rgba(16, 185, 129, 0.22)';
      ctx.fill();
      ctx.strokeStyle = isActive ? '#38bdf8' : '#10b981';
    } else if (q.status === 'yanlis') {
      ctx.fillStyle = 'rgba(244, 63, 94, 0.22)';
      ctx.fill();
      ctx.strokeStyle = isActive ? '#38bdf8' : '#f43f5e';
    } else {
      ctx.fillStyle = 'rgba(100, 116, 139, 0.22)';
      ctx.fill();
      ctx.strokeStyle = isActive ? '#38bdf8' : '#64748b';
    }
    ctx.lineWidth = isActive ? 2 : 1;
    ctx.stroke();

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '700 9.5px monospace';
    ctx.fillText(`S${q.number}`, cx + 7, cy + 13);

    ctx.fillStyle = isScanned
      ? q.status === 'dogru'
        ? '#34d399'
        : q.status === 'yanlis'
          ? '#fb7185'
          : '#94a3b8'
      : '#64748b';
    ctx.font = '800 11px monospace';
    const stuTxt = q.studentAnswer ?? '-';
    ctx.fillText(
      isScanned ? `${stuTxt}/${q.correctAnswer}` : `?/${q.correctAnswer}`,
      cx + 7,
      cy + 26
    );

    if (isScanned) {
      ctx.textAlign = 'right';
      ctx.fillText(
        q.status === 'dogru' ? '✓' : q.status === 'yanlis' ? '✕' : '○',
        cx + chipW - 7,
        cy + 22
      );
      ctx.textAlign = 'left';
    }
  });

  // Live Score & Net Summary Strip
  const statsY = rightY + 272;
  const statW = (rightW - 44) / 4;
  const statItems = [
    { label: 'DOĞRU', val: String(running.correct), color: '#34d399', border: 'rgba(16,185,129,0.45)' },
    { label: 'YANLIŞ', val: String(running.wrong), color: '#fb7185', border: 'rgba(244,63,94,0.45)' },
    { label: 'BOŞ', val: String(running.blank), color: '#cbd5e1', border: 'rgba(148,163,184,0.35)' },
    { label: 'NET', val: running.net.toFixed(2), color: '#38bdf8', border: 'rgba(56,189,248,0.55)' },
  ];

  statItems.forEach((st, idx) => {
    const sx = rightX + 14 + idx * (statW + 6);
    drawRoundedRect(ctx, sx, statsY, statW, 54, 9);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.92)';
    ctx.fill();
    ctx.strokeStyle = st.border;
    ctx.lineWidth = sceneIndex === 2 ? 1.8 : 1;
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 9.5px system-ui, sans-serif';
    ctx.fillText(st.label, sx + 10, statsY + 18);

    ctx.fillStyle = st.color;
    ctx.font = '800 18px monospace';
    ctx.fillText(st.val, sx + 10, statsY + 42);
  });

  // Bottom Formula / Karne Result Card
  const cardY = rightY + 336;
  drawRoundedRect(ctx, rightX + 14, cardY, rightW - 28, 60, 10);
  if (sceneIndex === 3) {
    ctx.fillStyle = 'rgba(16, 185, 129, 0.2)';
    ctx.fill();
    ctx.strokeStyle = '#10b981';
  } else if (sceneIndex === 2) {
    ctx.fillStyle = 'rgba(14, 165, 233, 0.2)';
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
  } else {
    ctx.fillStyle = 'rgba(30, 41, 59, 0.85)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
  }
  ctx.lineWidth = 1.4;
  ctx.stroke();

  if (sceneIndex === 3) {
    ctx.fillStyle = '#34d399';
    ctx.font = '800 11px system-ui, sans-serif';
    ctx.fillText('KARNE & KURUM SIRALAMASI HAZIR', rightX + 26, cardY + 22);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 12.5px system-ui, sans-serif';
    ctx.fillText(
      `Puan: ${running.score.toFixed(1)} · Başarı: %${running.successPct} · QR Karne & Veli PDF Hazır`,
      rightX + 26,
      cardY + 44
    );
  } else {
    const formulaTxt =
      timeline.penaltyDivisor > 0
        ? `Net Formülü: Doğru (${running.correct}) - [Yanlış (${running.wrong}) / ${timeline.penaltyDivisor}] = ${running.net.toFixed(2)} Net`
        : `Net Formülü: Doğru (${running.correct}) = ${running.net.toFixed(2)} Net (Yanlış Götürmez)`;
    ctx.fillStyle = '#7dd3fc';
    ctx.font = '700 10.5px system-ui, sans-serif';
    ctx.fillText('OTOMATİK PUANLAMA MOTORU', rightX + 26, cardY + 22);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 12px monospace';
    ctx.fillText(formulaTxt, rightX + 26, cardY + 44);
  }

  // Bottom Narration Bar
  drawRoundedRect(ctx, 20, CANVAS_H - 40, CANVAS_W - 40, 28, 8);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
  ctx.fill();
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '600 11.5px system-ui, sans-serif';
  ctx.fillText(`${scene.title} — ${scene.subtitle}`, 32, CANVAS_H - 22);
}

export function OmrAnalysisVideoModal({
  open,
  onClose,
  institutionName,
  examTitle,
  studentName,
  studentNumber,
  classroom,
  bookletCode,
  bookletNumber,
  bookletPattern,
  gradeProfile,
  penaltyDivisor,
  answerKeyRaw,
  studentAnswersRaw,
  subjectNamesByIndex,
}: OmrAnalysisVideoModalProps) {
  const [progress01, setProgress01] = useState<number>(0);
  const [playing, setPlaying] = useState<boolean>(true);
  const [speed, setSpeed] = useState<1 | 1.5>(1);
  const [recordingBusy, setRecordingBusy] = useState<boolean>(false);
  const [videoNotice, setVideoNotice] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const progressRef = useRef<number>(0);
  const lastTsRef = useRef<number | null>(null);

  const timeline = useMemo(
    () =>
      buildOmrAnalysisDemoTimeline({
        institutionName,
        examTitle,
        studentName,
        studentNumber,
        classroom,
        bookletCode,
        bookletNumber,
        bookletPattern,
        gradeProfile,
        penaltyDivisor,
        answerKeyRaw,
        studentAnswersRaw,
        subjectNamesByIndex,
      }),
    [
      institutionName,
      examTitle,
      studentName,
      studentNumber,
      classroom,
      bookletCode,
      bookletNumber,
      bookletPattern,
      gradeProfile,
      penaltyDivisor,
      answerKeyRaw,
      studentAnswersRaw,
      subjectNamesByIndex,
    ]
  );

  const currentFrame = useMemo(
    () => computeOmrDemoVideoFrame(timeline, progress01),
    [timeline, progress01]
  );

  // Reset to start whenever modal opens
  useEffect(() => {
    if (!open) return;
    progressRef.current = 0;
    lastTsRef.current = null;
    setProgress01(0);
    setPlaying(true);
    setVideoNotice(null);
  }, [open]);

  // Escape key closes modal
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !recordingBusy) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, recordingBusy]);

  // Draw current progress onto canvas
  useEffect(() => {
    if (!open) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    drawOmrDemoCanvas(ctx, timeline, progress01);
  }, [open, timeline, progress01]);

  // Animation loop
  useEffect(() => {
    if (!open || !playing || recordingBusy) {
      lastTsRef.current = null;
      return;
    }

    let rafId = 0;
    const step = (ts: number) => {
      if (lastTsRef.current === null) {
        lastTsRef.current = ts;
      }
      const deltaMs = Math.max(0, ts - lastTsRef.current);
      lastTsRef.current = ts;

      const next = progressRef.current + (deltaMs * speed) / BASE_DURATION_MS;
      if (next >= 1) {
        progressRef.current = 1;
        setProgress01(1);
        setPlaying(false);
        return;
      }
      progressRef.current = next;
      setProgress01(next);
      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [open, playing, speed, recordingBusy]);

  const handleReplay = useCallback(() => {
    progressRef.current = 0;
    lastTsRef.current = null;
    setProgress01(0);
    setPlaying(true);
  }, []);

  const handleJumpScene = useCallback((sceneIdx: 0 | 1 | 2 | 3) => {
    const startVal = timeline.scenes[sceneIdx]?.start01 ?? 0;
    const target = Math.min(0.99, startVal + 0.02);
    progressRef.current = target;
    lastTsRef.current = null;
    setProgress01(target);
    setPlaying(true);
  }, [timeline]);

  const handleDownloadWebmVideo = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    if (
      typeof MediaRecorder === 'undefined' ||
      typeof canvas.captureStream !== 'function'
    ) {
      setVideoNotice(
        'Tarayıcınız doğrudan video kaydını (.webm) desteklemiyor; interaktif simülasyonu buradan tam ekran izleyebilirsiniz.'
      );
      return;
    }

    const mimeCandidates = [
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm',
    ];
    const supportedMime = mimeCandidates.find((m) =>
      typeof MediaRecorder.isTypeSupported === 'function'
        ? MediaRecorder.isTypeSupported(m)
        : true
    );

    setRecordingBusy(true);
    setPlaying(false);
    setVideoNotice('Animasyonlu analiz videosu (.webm) kaydediliyor (yaklaşık 8 saniye)...');

    try {
      const stream = canvas.captureStream(30);
      const recorder = supportedMime
        ? new MediaRecorder(stream, { mimeType: supportedMime })
        : new MediaRecorder(stream);

      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      const donePromise = new Promise<Blob>((resolve, reject) => {
        recorder.onstop = () => {
          resolve(new Blob(chunks, { type: supportedMime || 'video/webm' }));
        };
        recorder.onerror = () => {
          reject(new Error('Video kaydı tamamlanamadı.'));
        };
      });

      recorder.start(200);

      const ctx = canvas.getContext('2d');
      const totalRecordMs = 8000;
      const startTime = performance.now();

      await new Promise<void>((resolve) => {
        const renderStep = (now: number) => {
          const p = Math.min(1, (now - startTime) / totalRecordMs);
          progressRef.current = p;
          setProgress01(p);
          if (ctx) {
            drawOmrDemoCanvas(ctx, timeline, p);
          }
          if (p < 1) {
            window.requestAnimationFrame(renderStep);
          } else {
            window.setTimeout(resolve, 250);
          }
        };
        window.requestAnimationFrame(renderStep);
      });

      recorder.stop();
      stream.getTracks().forEach((t) => t.stop());
      const blob = await donePromise;
      const slug = normalizeTurkishSlug(timeline.examTitle || 'deneme');
      triggerDownload(
        blob,
        `Optik-Analiz-Nasil-Yapilir-${timeline.bookletCode}-${slug}.webm`
      );
      setVideoNotice(
        `Video indirildi: Optik-Analiz-Nasil-Yapilir-${timeline.bookletCode}-${slug}.webm`
      );
    } catch (err) {
      setVideoNotice(
        err instanceof Error
          ? `Video oluşturulamadı: ${err.message}`
          : 'Video kaydı sırasında beklenmeyen bir hata oluştu.'
      );
    } finally {
      setRecordingBusy(false);
    }
  };

  if (!open) return null;

  return (
    <div
      data-testid="omr-analysis-video-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="omr-video-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/75 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget && !recordingBusy) {
          onClose();
        }
      }}
    >
      <div
        className="surface-card rounded-2xl w-full max-w-5xl overflow-hidden shadow-2xl border flex flex-col max-h-[94vh]"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        {/* Modal Header */}
        <div
          className="px-4 sm:px-5 py-3.5 border-b flex items-center justify-between gap-3"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Film className="w-5 h-5 shrink-0" style={{ color: 'var(--accent-primary)' }} aria-hidden="true" />
            <div className="min-w-0">
              <h2 id="omr-video-modal-title" className="text-sm sm:text-base font-extrabold truncate">
                Cevap Anahtarı &amp; Optik Kağıt Analizi Nasıl Yapılır? (Video Anlatım)
              </h2>
              <p className="text-[11px] truncate" style={{ color: 'var(--text-secondary)' }}>
                {timeline.isUsingLiveData
                  ? `Aktif öğrencinin (${timeline.studentName}) gerçek optik verisi üzerinden canlı simülasyon`
                  : `Örnek 20 soruluk optik kağıt ve ${timeline.bookletCode} kitapçığı üzerinden adım adım gösterim`}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={recordingBusy}
            onClick={onClose}
            data-testid="omr-video-close-btn"
            aria-label="Video penceresini kapat"
            className="p-1.5 rounded-lg surface-alt hover:opacity-80 cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 space-y-3.5 overflow-y-auto">
          {/* Scene Step Tabs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {timeline.scenes.map((sc) => {
              const active = currentFrame.sceneIndex === sc.index;
              return (
                <button
                  key={sc.id}
                  type="button"
                  disabled={recordingBusy}
                  data-testid={`omr-video-scene-${sc.index}`}
                  onClick={() => handleJumpScene(sc.index)}
                  className={`px-3 py-2 rounded-xl text-left text-xs font-bold border transition-all cursor-pointer disabled:opacity-50 ${
                    active ? 'btn-3d' : 'surface-alt'
                  }`}
                  style={!active ? { borderColor: 'var(--border-subtle)' } : undefined}
                >
                  <div className="truncate">{sc.shortLabel}</div>
                  <div className="text-[10px] opacity-80 font-normal truncate mt-0.5">
                    {sc.index === 0
                      ? 'A/B/C/D & QR Kilidi'
                      : sc.index === 1
                        ? 'Baloncuk Eşleştirme'
                        : sc.index === 2
                          ? 'Doğru-Yanlış-Net'
                          : 'Karne & Sıralama'}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Interactive HD Canvas Player */}
          <div className="rounded-xl overflow-hidden border bg-slate-950 shadow-inner" style={{ borderColor: 'var(--border-subtle)' }}>
            <canvas
              ref={canvasRef}
              width={CANVAS_W}
              height={CANVAS_H}
              data-testid="omr-video-canvas"
              className="w-full h-auto aspect-video block"
            />
          </div>

          {/* Controls & Scrubber */}
          <div className="surface-alt rounded-xl p-3 space-y-2.5 border" style={{ borderColor: 'var(--border-subtle)' }}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={recordingBusy}
                  data-testid="omr-video-play-toggle"
                  onClick={() => {
                    if (progress01 >= 0.999) {
                      handleReplay();
                    } else {
                      setPlaying((p) => !p);
                    }
                  }}
                  className="btn-3d px-3.5 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {playing ? (
                    <>
                      <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Duraklat</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{progress01 >= 0.999 ? 'Tekrar İzle' : 'Oynat'}</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={recordingBusy}
                  data-testid="omr-video-replay-btn"
                  onClick={handleReplay}
                  className="btn-3d-secondary px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Baştan Al</span>
                </button>

                <button
                  type="button"
                  disabled={recordingBusy}
                  onClick={() => setSpeed((s) => (s === 1 ? 1.5 : 1))}
                  className="btn-3d-secondary px-2.5 py-1.5 rounded-lg text-xs font-mono-num font-bold cursor-pointer disabled:opacity-50"
                >
                  Hız: {speed}x
                </button>
              </div>

              <button
                type="button"
                disabled={recordingBusy}
                data-testid="omr-video-download-btn"
                onClick={() => void handleDownloadWebmVideo()}
                className="px-3.5 py-1.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer disabled:opacity-60"
              >
                {recordingBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>
                  {recordingBusy ? 'Video Kaydediliyor...' : 'Videoyu İndir (.webm)'}
                </span>
              </button>
            </div>

            <div className="flex items-center gap-3">
              <span className="text-[11px] font-mono-num font-bold w-12" style={{ color: 'var(--text-secondary)' }}>
                %{Math.round(progress01 * 100)}
              </span>
              <input
                type="range"
                min={0}
                max={1000}
                value={Math.round(progress01 * 1000)}
                disabled={recordingBusy}
                data-testid="omr-video-scrubber"
                aria-label="Video zaman çubuğu"
                onChange={(e) => {
                  const next = Number(e.target.value) / 1000;
                  progressRef.current = next;
                  setProgress01(next);
                  setPlaying(false);
                }}
                className="w-full accent-sky-600 cursor-pointer"
              />
              <span className="text-[11px] font-mono-num font-bold shrink-0" style={{ color: 'var(--text-secondary)' }}>
                {currentFrame.scannedCount}/{timeline.questions.length} Soru
              </span>
            </div>

            {videoNotice && (
              <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5 pt-0.5">
                <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{videoNotice}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
