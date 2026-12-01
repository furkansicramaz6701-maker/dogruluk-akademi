import { ChangeEvent, useMemo, useState } from 'react';
import JSZip from 'jszip';
import {
  Archive,
  Award,
  Check,
  CheckCircle2,
  Copy,
  FileDown,
  FileText,
  Images,
  Loader2,
  Plus,
  Send,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  BookletCode,
  CoverConfig,
  ExamQuestion,
  GradeProfile,
  PenaltyDivisor,
  PersistedExamRecord,
  StudentRecord,
} from '../types/academy';
import {
  BOOKLET_CODES,
  normalizeExternalAnswerKeyString,
} from '../utils/bookletDistribution';
import { buildCohortParentWhatsAppMessage, buildCohortWhatsAppHref } from '../utils/cohortPublisherBatch';
import { copyTextSafely } from '../utils/clipboard';
import { normalizeTurkishSlug, uint8ArrayToPdfBlob } from '../utils/downloadHelpers';
import { defaultClassroomForGrade } from '../utils/excelExport';
import {
  evaluateMultiImageOmrBatch,
  MultiOmrBatchItem,
  MultiOmrBatchResult,
  MultiOmrEvaluatedEntry,
  parseFileNameStudentHint,
} from '../utils/multiImageOmrBatch';
import {
  normalizeDetectedAnswersString,
  prepareImageForOmrUpload,
  safeParseOmrApiResponse,
} from '../utils/omrImagePrep';
import { isImageUploadFile } from '../utils/opticalRegionEditor';
import { buildInstitutionScoreAnalytics } from '../utils/institutionScoreAnalytics';
import {
  generateKurumPuanListesiPdf,
  generateParentInformationReportPdf,
  generatePublisherCohortRankingPdf,
  generateStudentReportCardPdf,
  triggerDownload,
} from '../utils/pdfAndZip';
import QRCode from 'qrcode';
import { extractBothQrCodesFromImageFile } from '../utils/qrKeyIntegration';
import {
  buildStudentDigitalKarneUrl,
  parseDigitalKarneQuery,
} from '../utils/digitalKarneQr';

interface MultiImageOmrBatchPanelProps {
  institutionId: string;
  institutionName: string;
  institutionCode8: string;
  gradeProfile: GradeProfile;
  questions: ExamQuestion[];
  cover: CoverConfig;
  students: StudentRecord[];
  answerKeysByBooklet: Partial<Record<BookletCode, string>>;
  fallbackAnswerKey: string;
  penaltyDivisor: PenaltyDivisor;
  publisherName?: string;
  examTitle: string;
  examDate: string;
  subjectScopeId?: string;
  subjectScopeName?: string;
  onUpdateAnswerKey?: (nextKey: string) => void;
  onFocusAnswerKeySection?: () => void;
  onCommitBatchRecords?: (records: PersistedExamRecord[], summaryMsg?: string) => void;
  onOpenStudentInKarne?: (record: PersistedExamRecord) => void;
}

function readPreviewDataUrl(file: File): Promise<string> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => resolve('');
    reader.readAsDataURL(file);
  });
}

export function MultiImageOmrBatchPanel({
  institutionId,
  institutionName,
  institutionCode8,
  gradeProfile,
  questions,
  cover,
  students,
  answerKeysByBooklet,
  fallbackAnswerKey,
  penaltyDivisor,
  publisherName,
  examTitle,
  examDate,
  subjectScopeId = 'all',
  subjectScopeName,
  onUpdateAnswerKey,
  onFocusAnswerKeySection,
  onCommitBatchRecords,
  onOpenStudentInKarne,
}: MultiImageOmrBatchPanelProps) {
  const [items, setItems] = useState<MultiOmrBatchItem[]>([]);
  const [scanningBatch, setScanningBatch] = useState<boolean>(false);
  const [autoEvaluateOnScan, setAutoEvaluateOnScan] = useState<boolean>(true);
  const [batchResult, setBatchResult] = useState<MultiOmrBatchResult | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [errorNote, setErrorNote] = useState<string | null>(null);
  const [exportingKey, setExportingKey] = useState<string | null>(null);
  const [copiedRowId, setCopiedRowId] = useState<string | null>(null);
  const [localPublisherName, setLocalPublisherName] = useState<string>(publisherName || '');

  const effectivePublisher = (localPublisherName || publisherName || '').trim();
  const expectedCount = Math.max(1, questions.length);
  const defaultClassroom = defaultClassroomForGrade(gradeProfile.id);

  const effectivePrimaryKey = useMemo(
    () =>
      normalizeExternalAnswerKeyString(
        fallbackAnswerKey || answerKeysByBooklet[cover.bookletCode] || answerKeysByBooklet.A || '',
        gradeProfile.optionCount
      ),
    [fallbackAnswerKey, answerKeysByBooklet, cover.bookletCode, gradeProfile.optionCount]
  );

  const keyReadyCount = effectivePrimaryKey.length;

  const runBatchEvaluation = (
    targetItems: MultiOmrBatchItem[],
    explicitKeyOverride?: string
  ): boolean => {
    const activeKeyStr = normalizeExternalAnswerKeyString(
      explicitKeyOverride ?? effectivePrimaryKey,
      gradeProfile.optionCount
    );
    if (activeKeyStr.length === 0) {
      setErrorNote('Değerlendirme için önce cevap anahtarını girin veya fotoğraftan yükleyin.');
      return false;
    }
    const readyWithAnswers = targetItems.filter((it) => it.rawAnswers.trim().length > 0);
    if (readyWithAnswers.length === 0) {
      setErrorNote('En az 1 öğrenci satırında optik cevap dizisi bulunmalıdır.');
      return false;
    }

    setErrorNote(null);
    const result = evaluateMultiImageOmrBatch({
      items: readyWithAnswers,
      gradeProfile,
      questions,
      answerKeysByBooklet,
      fallbackAnswerKey: activeKeyStr,
      penaltyDivisor,
      examTitle: examTitle || `${gradeProfile.shortLabel} Deneme`,
      examDate: examDate || new Date().toLocaleDateString('tr-TR'),
      publisherName: effectivePublisher || undefined,
      institutionId,
      subjectScopeId,
      subjectScopeName,
    });

    setBatchResult(result);
    if (result.persistedRecords.length > 0) {
      onCommitBatchRecords?.(
        result.persistedRecords,
        `${result.persistedRecords.length} öğrencinin sınav sonucu Kurum & Sınıf sıralamasıyla Analiz Kasasına kaydedildi.`
      );
      setStatusNote(
        `${result.summary.participantCount} öğrenci otomatik değerlendirildi. Kurum 1.si: ${result.summary.topStudentName} (${result.summary.topScore.toFixed(1)} Puan).`
      );
    }
    return result.persistedRecords.length > 0;
  };

  const handleMultiFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).filter((f) => isImageUploadFile(f));
    e.target.value = '';
    if (files.length === 0) {
      setErrorNote('Lütfen en az bir optik kağıt görseli (PNG, JPG, WEBP) seçin.');
      return;
    }

    setErrorNote(null);
    setBatchResult(null);
    setScanningBatch(true);

    const startOffset = items.length;
    const initialRows: MultiOmrBatchItem[] = files.map((file, idx) => {
      const hint = parseFileNameStudentHint(file.name, students, defaultClassroom, startOffset + idx + 1);
      return {
        id: `multi-img-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        fileName: file.name,
        status: 'scanning',
        studentName: hint.studentName,
        studentNumber8: hint.studentNumber8,
        classroom: hint.classroom,
        bookletCode: hint.bookletCode ?? cover.bookletCode,
        rawAnswers: '',
        qrDetected: false,
      };
    });

    const priorItems = items;
    setItems((prev) => [...prev, ...initialRows]);

    const scanOne = async (file: File, row: MultiOmrBatchItem): Promise<MultiOmrBatchItem> => {
      const previewDataUrl = await readPreviewDataUrl(file);
      let qrHit = false;
      let qrStuName: string | undefined;
      let qrStuNo: string | undefined;
      let qrClassroom: string | undefined;
      let qrBooklet: BookletCode | undefined;

      try {
        const dualQr = await extractBothQrCodesFromImageFile(file, {
          preferredInstitutionCode8: institutionCode8,
          quickScan: true,
        });
        if (dualQr.karneQrUrl) {
          qrHit = true;
          const parsedQ = parseDigitalKarneQuery(
            dualQr.karneQrUrl.includes('?')
              ? dualQr.karneQrUrl.slice(dualQr.karneQrUrl.indexOf('?'))
              : dualQr.karneQrUrl
          );
          if (parsedQ?.studentName) qrStuName = parsedQ.studentName;
          if (parsedQ?.studentNumber8) qrStuNo = parsedQ.studentNumber8;
          if (parsedQ?.classroom) qrClassroom = parsedQ.classroom;
        }
        if (dualQr.decodedAnalysis?.valid && dualQr.decodedAnalysis.payload) {
          qrHit = true;
          qrBooklet = dualQr.decodedAnalysis.payload.bookletCode;
        }
      } catch {
        // Ignore QR error on non-QR sheets
      }

      let detectedAnswers = '';
      let scanWarning: string | undefined;
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 8000);
      try {
        const prepared = await prepareImageForOmrUpload(file, 1400, 0.84);
        const resp = await fetch('/api/omr/parse-file', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            fileBase64: prepared.base64,
            fileMimeType: prepared.mimeType,
            mode: 'student',
            expectedCount,
            optionCount: gradeProfile.optionCount,
            subjectName: subjectScopeName || '',
          }),
        });
        const rawText = await resp.text();
        const parsedApi = safeParseOmrApiResponse(resp.status, rawText);
        if (parsedApi.ok && parsedApi.answersString) {
          detectedAnswers = normalizeDetectedAnswersString(
            parsedApi.answersString,
            expectedCount,
            gradeProfile.optionCount
          );
          if (parsedApi.bookletCode && !qrBooklet) {
            qrBooklet = parsedApi.bookletCode;
          }
          if (parsedApi.detectedStudentNumber && !qrStuNo) {
            qrStuNo = parsedApi.detectedStudentNumber;
          }
        } else if (!parsedApi.ok) {
          scanWarning =
            parsedApi.error || 'Optik otomatik okuma yanıt vermedi; cevap dizisini elle girebilirsiniz.';
        }
      } catch {
        scanWarning = 'Görsel eklendi; cevap dizisini doğrudan girebilirsiniz.';
      } finally {
        window.clearTimeout(timeoutId);
      }

      const matchedByNo = qrStuNo
        ? students.find((s) => s.studentNumber8 === qrStuNo)
        : undefined;

      const updatedRow: MultiOmrBatchItem = {
        ...row,
        previewDataUrl,
        status: 'ready',
        qrDetected: qrHit,
        studentName: matchedByNo?.fullName || qrStuName || row.studentName,
        studentNumber8: matchedByNo?.studentNumber8 || qrStuNo || row.studentNumber8,
        classroom: matchedByNo?.classroom || qrClassroom || row.classroom,
        bookletCode: qrBooklet || row.bookletCode,
        rawAnswers: detectedAnswers || row.rawAnswers,
        errorMessage: detectedAnswers ? undefined : scanWarning,
      };

      setItems((prev) =>
        prev.map((it) => (it.id === row.id ? updatedRow : it))
      );
      return updatedRow;
    };

    const resolvedNewRows: MultiOmrBatchItem[] = [];
    // Process 2 images concurrently
    for (let i = 0; i < files.length; i += 2) {
      const batchSlice = files.slice(i, i + 2);
      const chunkResults = await Promise.all(
        batchSlice.map((f, j) => scanOne(f, initialRows[i + j]))
      );
      resolvedNewRows.push(...chunkResults);
    }

    setScanningBatch(false);
    const allCombined = [...priorItems, ...resolvedNewRows];
    const readyCount = allCombined.filter((r) => r.rawAnswers.trim().length > 0).length;

    if (autoEvaluateOnScan && keyReadyCount > 0 && readyCount > 0) {
      runBatchEvaluation(allCombined);
    } else {
      setStatusNote(
        `${files.length} optik görsel sıraya alındı. Cevapları ve cevap anahtarını kontrol edip "Tümünü Değerlendir & Sırala" butonuna basın.`
      );
    }
  };

  const handleAddManualRow = () => {
    const nextIdx = items.length + 1;
    setItems((prev) => [
      ...prev,
      {
        id: `multi-manual-${Date.now()}-${nextIdx}`,
        fileName: `Manuel Giriş #${nextIdx}`,
        status: 'ready',
        studentName: `Öğrenci ${nextIdx}`,
        studentNumber8: String(26000000 + nextIdx),
        classroom: defaultClassroom,
        bookletCode: cover.bookletCode,
        rawAnswers: '',
      },
    ]);
    setErrorNote(null);
  };

  const handleEvaluateBatch = () => {
    runBatchEvaluation(items);
  };

  const buildCohortPdfConfig = () => ({
    publisherName: effectivePublisher || 'Harici Yayın Denemesi',
    examTitle: examTitle || `${gradeProfile.shortLabel} Deneme`,
    examDate: examDate || new Date().toLocaleDateString('tr-TR'),
    questionCount: expectedCount,
    penaltyDivisor,
    publisherPromoNote: '',
  });

  const handleDownloadRankingPdf = async () => {
    if (!batchResult || batchResult.rankedRows.length === 0) return;
    setExportingKey('ranking-pdf');
    try {
      const pdfBytes = await generatePublisherCohortRankingPdf({
        rows: batchResult.rankedRows,
        summary: batchResult.summary,
        config: buildCohortPdfConfig(),
        academyName: institutionName,
        institutionCode8,
        gradeProfile,
        cover,
      });
      const slug = normalizeTurkishSlug(effectivePublisher || examTitle || 'kurum-siralamasi');
      triggerDownload(uint8ArrayToPdfBlob(pdfBytes), `Kurum-Sinif-Sirali-Liste-${slug}.pdf`);
      setErrorNote(null);
      setStatusNote(`Kurum & Sınıf Sıralı Liste PDF indirildi (${batchResult.rankedRows.length} öğrenci).`);
    } catch (err) {
      setErrorNote(
        err instanceof Error
          ? `Kurum Sıralama PDF oluşturulamadı: ${err.message}`
          : 'Kurum Sıralama PDF hazırlanırken bir hata oluştu.'
      );
    } finally {
      setExportingKey(null);
    }
  };

  const handleDownloadKurumPuanListesiPdf = async () => {
    if (!batchResult || batchResult.persistedRecords.length === 0) return;
    setExportingKey('kurum-puan-pdf');
    try {
      const analyticsSummary = buildInstitutionScoreAnalytics({
        examHistory: batchResult.persistedRecords,
        gradeProfile,
        penaltyDivisor,
      });
      const pdfBytes = await generateKurumPuanListesiPdf({
        summary: analyticsSummary,
        academyName: institutionName,
        institutionCode8,
        gradeProfile,
        cover,
        examTitle: examTitle || `${gradeProfile.shortLabel} Deneme`,
        publisherName: effectivePublisher || undefined,
      });
      const slug = normalizeTurkishSlug(effectivePublisher || examTitle || 'kurum-puan-listesi');
      triggerDownload(uint8ArrayToPdfBlob(pdfBytes), `Kurum-Puan-Listesi-${slug}.pdf`);
      setErrorNote(null);
      setStatusNote('Kurum Puan Listesi PDF indirildi.');
    } catch (err) {
      setErrorNote(
        err instanceof Error
          ? `Kurum Puan Listesi PDF oluşturulamadı: ${err.message}`
          : 'Kurum Puan Listesi PDF hazırlanırken bir hata oluştu.'
      );
    } finally {
      setExportingKey(null);
    }
  };

  const buildEntryQr = async (entry: MultiOmrEvaluatedEntry) => {
    const qDetails = entry.analysis.questionDetails ?? [];
    const encodedStu = qDetails.map((q) => q.studentAnswer || '-').join('');
    const encodedKey = qDetails.map((q) => q.correctAnswer || '-').join('');
    const digitalUrl = buildStudentDigitalKarneUrl({
      institutionCode8,
      gradeId: entry.analysis.gradeId || gradeProfile.id,
      studentNumber: entry.studentNumber8,
      studentName: entry.studentName,
      classroom: entry.classroom,
      isSampleDemo: false,
      studentAnswers: encodedStu,
      answerKey: encodedKey,
      bookletCode: entry.bookletCode,
      examTitle: examTitle || cover.examTitle,
      penaltyDivisor: entry.analysis.penaltyDivisor ?? penaltyDivisor,
    });
    const qrCodeDataUrl = await QRCode.toDataURL(digitalUrl, {
      width: 240,
      margin: 1,
      errorCorrectionLevel: digitalUrl.length > 180 ? 'L' : 'M',
    }).catch(() => undefined);
    return { digitalUrl, qrCodeDataUrl };
  };

  const handleDownloadSingleParentPdf = async (entry: MultiOmrEvaluatedEntry) => {
    setExportingKey(`parent-${entry.itemId}`);
    try {
      const { digitalUrl, qrCodeDataUrl } = await buildEntryQr(entry);
      const { bytes, report } = await generateParentInformationReportPdf({
        analysis: entry.analysis,
        cover: {
          ...cover,
          bookletCode: entry.bookletCode,
          examTitle: examTitle || cover.examTitle,
          examDate: examDate || cover.examDate,
          isSampleDemo: false,
        },
        gradeProfile,
        hasLiveAnalysis: true,
        institutionName,
        institutionCode8,
        qrCodeDataUrl,
        digitalKarneUrl: digitalUrl,
      });
      triggerDownload(uint8ArrayToPdfBlob(bytes), report.safeFilename);
      setErrorNote(null);
      setStatusNote(`${entry.studentName} için Veli A4 PDF indirildi.`);
    } catch (err) {
      setErrorNote(
        err instanceof Error
          ? `${entry.studentName} için Veli PDF hazırlanamadı: ${err.message}`
          : `${entry.studentName} için Veli PDF hazırlanırken bir hata oluştu.`
      );
    } finally {
      setExportingKey(null);
    }
  };

  const handleDownloadSingleKarnePdf = async (entry: MultiOmrEvaluatedEntry) => {
    setExportingKey(`karne-${entry.itemId}`);
    try {
      const { digitalUrl, qrCodeDataUrl } = await buildEntryQr(entry);
      const bytes = await generateStudentReportCardPdf(
        entry.analysis,
        {
          ...cover,
          bookletCode: entry.bookletCode,
          examTitle: examTitle || cover.examTitle,
          examDate: examDate || cover.examDate,
          isSampleDemo: false,
        },
        gradeProfile,
        { qrCodeDataUrl, digitalKarneUrl: digitalUrl }
      );
      const slug = normalizeTurkishSlug(entry.studentName || 'ogrenci');
      triggerDownload(uint8ArrayToPdfBlob(bytes), `Karne-${slug}-${entry.studentNumber8}.pdf`);
      setErrorNote(null);
      setStatusNote(`${entry.studentName} için Karne Analizi PDF indirildi.`);
    } catch (err) {
      setErrorNote(
        err instanceof Error
          ? `${entry.studentName} için Karne PDF hazırlanamadı: ${err.message}`
          : `${entry.studentName} için Karne PDF hazırlanırken bir hata oluştu.`
      );
    } finally {
      setExportingKey(null);
    }
  };

  const handleDownloadAllZip = async () => {
    if (!batchResult || batchResult.entries.length === 0) return;
    setExportingKey('all-zip');
    try {
      const zip = new JSZip();
      const analyticsSummary = buildInstitutionScoreAnalytics({
        examHistory: batchResult.persistedRecords,
        gradeProfile,
        penaltyDivisor,
      });
      const kurumBytes = await generateKurumPuanListesiPdf({
        summary: analyticsSummary,
        academyName: institutionName,
        institutionCode8,
        gradeProfile,
        cover,
        examTitle: examTitle || `${gradeProfile.shortLabel} Deneme`,
        publisherName: effectivePublisher || undefined,
      });
      zip.file('00-Kurum-Puan-Listesi.pdf', kurumBytes);

      const rankingBytes = await generatePublisherCohortRankingPdf({
        rows: batchResult.rankedRows,
        summary: batchResult.summary,
        config: buildCohortPdfConfig(),
        academyName: institutionName,
        institutionCode8,
        gradeProfile,
        cover,
      });
      zip.file('01-Kurum-ve-Sinif-Sirali-Liste.pdf', rankingBytes);

      for (let i = 0; i < batchResult.entries.length; i++) {
        const entry = batchResult.entries[i];
        const entryCover: CoverConfig = {
          ...cover,
          bookletCode: entry.bookletCode,
          examTitle: examTitle || cover.examTitle,
          examDate: examDate || cover.examDate,
          isSampleDemo: false,
        };
        const { digitalUrl, qrCodeDataUrl } = await buildEntryQr(entry);
        const karneBytes = await generateStudentReportCardPdf(
          entry.analysis,
          entryCover,
          gradeProfile,
          { qrCodeDataUrl, digitalKarneUrl: digitalUrl }
        );
        const { bytes, report } = await generateParentInformationReportPdf({
          analysis: entry.analysis,
          cover: entryCover,
          gradeProfile,
          hasLiveAnalysis: true,
          institutionName,
          institutionCode8,
          qrCodeDataUrl,
          digitalKarneUrl: digitalUrl,
        });
        const prefix = String(entry.rankedRow.rank).padStart(2, '0');
        const stuSlug = normalizeTurkishSlug(entry.studentName || `ogrenci-${i + 1}`);
        zip.file(`Karneler/${prefix}-${stuSlug}-Karne-Analizi.pdf`, karneBytes);
        zip.file(`Veli-Raporlari/${prefix}-${report.safeFilename}`, bytes);
      }

      const blob = await zip.generateAsync({ type: 'blob' });
      const slug = normalizeTurkishSlug(effectivePublisher || examTitle || 'toplu-karneler');
      triggerDownload(blob, `${slug}-Kurum-Siralama-Karne-ve-Veli-Raporlari.zip`);
      setErrorNote(null);
      setStatusNote(
        `${batchResult.entries.length} öğrencinin Karne PDF, Veli PDF ve Kurum Sıralama belgeleri tek ZIP olarak indirildi.`
      );
    } catch (err) {
      setErrorNote(
        err instanceof Error
          ? `Toplu Karne & Veli ZIP oluşturulamadı: ${err.message}`
          : 'Toplu Karne & Veli ZIP hazırlanırken bir hata oluştu.'
      );
    } finally {
      setExportingKey(null);
    }
  };

  const handleCopyWhatsApp = async (entry: MultiOmrEvaluatedEntry) => {
    if (!batchResult) return;
    const gapText = entry.analysis.topicGaps
      .filter((t) => t.status !== 'Tam Hakimiyet')
      .slice(0, 2)
      .map((t) => `${t.subject}: ${t.topic}`)
      .join(', ');
    const baseMsg = buildCohortParentWhatsAppMessage({
      row: entry.rankedRow,
      totalCount: batchResult.summary.participantCount || batchResult.rankedRows.length || 1,
      config: buildCohortPdfConfig(),
      summary: batchResult.summary,
      academyName: institutionName,
    });
    const fullMsg = gapText
      ? `${baseMsg}\n🎯 Öncelikli Konu Eksikleri: ${gapText}`
      : baseMsg;
    const ok = await copyTextSafely(fullMsg);
    if (ok) {
      setCopiedRowId(entry.itemId);
      setTimeout(() => setCopiedRowId(null), 1800);
    } else {
      setErrorNote('WhatsApp mesajı panoya kopyalanamadı.');
    }
  };

  return (
    <section
      data-testid="omr-multi-image-batch-panel"
      className="surface-card rounded-xl p-5 space-y-4 border"
      style={{ borderColor: 'var(--border-subtle)' }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <Images
            className="w-5 h-5 shrink-0 mt-0.5"
            style={{ color: 'var(--accent-primary)' }}
            aria-hidden="true"
          />
          <div>
            <h3 className="text-base font-extrabold">
              Karekodsız Çoklu Optik Fotoğraf Yükleme (Farklı Yayın / Toplu Karne)
            </h3>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
              İçinde karekod olmayan farklı yayın optik kağıtlarını toplu seçin; aktif cevap anahtarı ile okuyup anında Kurum Sırası, Sınıf Sırası, Puan, Konu Eksikleri ve Veli A4 PDF çıkarın.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`px-2.5 py-1 rounded-md text-[11px] font-mono-num font-bold border ${
              keyReadyCount > 0
                ? 'text-emerald-700 dark:text-emerald-300 border-emerald-400/50 bg-emerald-50/50 dark:bg-emerald-950/20'
                : 'text-amber-700 dark:text-amber-300 border-amber-400/50 bg-amber-50/50 dark:bg-amber-950/20'
            }`}
          >
            Aktif Anahtar: {keyReadyCount} / {expectedCount} Soru
          </span>
          {keyReadyCount === 0 && onFocusAnswerKeySection && (
            <button
              type="button"
              onClick={onFocusAnswerKeySection}
              className="btn-3d-secondary px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer"
            >
              Cevap Anahtarı Yükle
            </button>
          )}
        </div>
      </div>

      {/* Controls: Publisher Name + Synced Answer Key + Auto Eval + Multi Upload */}
      <div
        className="surface-alt rounded-xl p-3.5 space-y-3 border"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
          <label className="lg:col-span-4 text-xs font-semibold block">
            <span style={{ color: 'var(--text-secondary)' }}>Yayın / Deneme Kaynağı Adı</span>
            <input
              type="text"
              value={localPublisherName}
              onChange={(e) => setLocalPublisherName(e.target.value)}
              placeholder={publisherName || 'Örn. Özdebir / Töder / Hız Yayınları'}
              data-testid="omr-multi-publisher-input"
              className="mt-1 w-full rounded-lg px-3 py-2 text-xs font-semibold surface-card border"
              style={{ borderColor: 'var(--border-subtle)' }}
            />
          </label>

          <label className="lg:col-span-5 text-xs font-semibold block">
            <span style={{ color: 'var(--text-secondary)' }}>
              Cevap Anahtarı ({keyReadyCount}/{expectedCount} soru — Kurum Sıralaması İçin)
            </span>
            <input
              type="text"
              value={fallbackAnswerKey}
              onChange={(e) => {
                onUpdateAnswerKey?.(e.target.value.toUpperCase());
              }}
              placeholder="Örn: ABCDABCD... (Aktif anahtar ile senkronize)"
              data-testid="omr-multi-key-input"
              className="mt-1 w-full rounded-lg px-3 py-2 text-xs font-mono-num font-bold surface-card border"
              style={{ borderColor: 'var(--border-subtle)' }}
            />
          </label>

          <label className="lg:col-span-3 flex items-center gap-2 text-xs font-semibold py-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoEvaluateOnScan}
              onChange={(e) => setAutoEvaluateOnScan(e.target.checked)}
              data-testid="omr-multi-auto-eval-checkbox"
              className="w-4 h-4 rounded accent-emerald-600 cursor-pointer"
            />
            <span>Yükleyince Otomatik Sırala &amp; Karne Oluştur</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <label
            data-testid="omr-multi-upload-label"
            className="btn-3d px-3.5 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            {scanningBatch ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                <span>Görseller Okunuyor...</span>
              </>
            ) : (
              <>
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Çoklu Optik Fotoğraf Seç</span>
              </>
            )}
            <input
              type="file"
              multiple
              accept="image/*"
              data-testid="omr-multi-image-input"
              onChange={(e) => void handleMultiFileChange(e)}
              className="sr-only"
            />
          </label>

          <button
            type="button"
            data-testid="omr-multi-add-row-btn"
            onClick={handleAddManualRow}
            className="btn-3d-secondary px-3 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Satır Ekle</span>
          </button>

          {items.length > 0 && (
            <button
              type="button"
              data-testid="omr-multi-evaluate-btn"
              disabled={scanningBatch}
              onClick={handleEvaluateBatch}
              className="px-4 py-2 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm disabled:opacity-60"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Tümünü Değerlendir, Sırala &amp; Kaydet ({items.length})</span>
            </button>
          )}
        </div>
      </div>

      {statusNote && (
        <div className="surface-alt rounded-lg px-3.5 py-2.5 text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          <span>{statusNote}</span>
        </div>
      )}

      {errorNote && (
        <div className="rounded-lg px-3.5 py-2.5 text-xs font-semibold bg-rose-50 text-rose-800 border border-rose-200 dark:bg-rose-950/40 dark:text-rose-200 dark:border-rose-800">
          {errorNote}
        </div>
      )}

      {/* Uploaded Multi-Image Queue */}
      {items.length > 0 && (
        <div className="overflow-x-auto border rounded-xl" style={{ borderColor: 'var(--border-subtle)' }}>
          <table className="w-full text-xs">
            <thead>
              <tr
                className="border-b surface-alt"
                style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
              >
                <th className="py-2 px-2.5 text-left">#</th>
                <th className="py-2 px-2.5 text-left">Görsel</th>
                <th className="py-2 px-2.5 text-left">Ad Soyad</th>
                <th className="py-2 px-2.5 text-left">Öğr. No</th>
                <th className="py-2 px-2.5 text-left">Sınıf/Şube</th>
                <th className="py-2 px-2.5 text-left">Kitapçık</th>
                <th className="py-2 px-2.5 text-left">Cevap Dizisi ({expectedCount} soru)</th>
                <th className="py-2 px-2.5 text-right">İşlem</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item, idx) => (
                <tr
                  key={item.id}
                  data-testid={`omr-multi-row-${idx}`}
                  className="border-b last:border-b-0"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <td className="py-2 px-2.5 font-mono-num font-bold">{idx + 1}</td>
                  <td className="py-2 px-2.5">
                    <div className="flex items-center gap-2">
                      {item.previewDataUrl ? (
                        <img
                          src={item.previewDataUrl}
                          alt={item.fileName}
                          className="w-9 h-11 object-cover rounded border shrink-0"
                          style={{ borderColor: 'var(--border-subtle)' }}
                        />
                      ) : (
                        <div className="w-9 h-11 rounded surface-alt flex items-center justify-center text-[10px] font-bold shrink-0">
                          {item.status === 'scanning' ? '...' : 'TXT'}
                        </div>
                      )}
                      <div className="min-w-0 max-w-[110px]">
                        <div className="truncate text-[11px] font-semibold" title={item.fileName}>
                          {item.fileName}
                        </div>
                        <div className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                          {item.status === 'scanning'
                            ? 'Taranıyor...'
                            : item.qrDetected
                              ? 'QR Algılandı'
                              : item.rawAnswers.trim()
                                ? `${item.rawAnswers.trim().length} karakter`
                                : 'Cevap bekliyor'}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="py-2 px-2.5">
                    <input
                      type="text"
                      value={item.studentName}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((x) => (x.id === item.id ? { ...x, studentName: e.target.value } : x))
                        )
                      }
                      data-testid={`omr-multi-name-${idx}`}
                      className="w-32 sm:w-36 rounded px-2 py-1 text-xs font-semibold surface-alt border"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    />
                  </td>
                  <td className="py-2 px-2.5">
                    <input
                      type="text"
                      value={item.studentNumber8}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((x) =>
                            x.id === item.id ? { ...x, studentNumber8: e.target.value } : x
                          )
                        )
                      }
                      className="w-24 rounded px-2 py-1 text-xs font-mono-num surface-alt border"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    />
                  </td>
                  <td className="py-2 px-2.5">
                    <input
                      type="text"
                      value={item.classroom}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((x) => (x.id === item.id ? { ...x, classroom: e.target.value } : x))
                        )
                      }
                      data-testid={`omr-multi-class-${idx}`}
                      className="w-18 rounded px-2 py-1 text-xs font-bold surface-alt border"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    />
                  </td>
                  <td className="py-2 px-2.5">
                    <select
                      value={item.bookletCode}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((x) =>
                            x.id === item.id
                              ? { ...x, bookletCode: e.target.value as BookletCode }
                              : x
                          )
                        )
                      }
                      className="rounded px-2 py-1 text-xs font-bold surface-alt border"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      {BOOKLET_CODES.map((code) => (
                        <option key={code} value={code}>
                          {code}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-2 px-2.5">
                    <input
                      type="text"
                      value={item.rawAnswers}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((x) =>
                            x.id === item.id ? { ...x, rawAnswers: e.target.value.toUpperCase() } : x
                          )
                        )
                      }
                      placeholder="ABCDE-ABCD..."
                      data-testid={`omr-multi-answers-${idx}`}
                      className="w-48 sm:w-64 rounded px-2 py-1 text-xs font-mono-num surface-alt border"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    />
                  </td>
                  <td className="py-2 px-2.5 text-right">
                    <button
                      type="button"
                      aria-label={`${item.studentName} satırını kaldır`}
                      onClick={() => setItems((prev) => prev.filter((x) => x.id !== item.id))}
                      className="p-1.5 rounded hover:bg-rose-500/10 text-rose-600 dark:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Evaluated Ranking Results & Instant A4 Parent / Karne PDFs */}
      {batchResult && batchResult.entries.length > 0 && (
        <div
          data-testid="omr-multi-results-section"
          className="surface-alt rounded-xl p-4 space-y-4 border"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-extrabold flex items-center gap-2">
                <Award className="w-4 h-4 text-amber-500" aria-hidden="true" />
                <span>
                  Kurum &amp; Sınıf Sıralama Sonuçları ({batchResult.summary.participantCount} Öğrenci)
                </span>
              </div>
              <p className="text-xs font-mono-num mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                Kurum Ort. Net: <strong>{batchResult.summary.avgNet.toFixed(2)}</strong> · Kurum Ort. Puan: <strong>{batchResult.summary.avgScore.toFixed(1)}</strong> · Kurum 1.si: <strong>{batchResult.summary.topStudentName}</strong>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="omr-multi-kurum-puan-pdf-btn"
                disabled={exportingKey !== null}
                onClick={() => void handleDownloadKurumPuanListesiPdf()}
                className="btn-3d px-3.5 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {exportingKey === 'kurum-puan-pdf' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>Kurum Puan Listesi (PDF)</span>
              </button>

              <button
                type="button"
                data-testid="omr-multi-ranking-pdf-btn"
                disabled={exportingKey !== null}
                onClick={() => void handleDownloadRankingPdf()}
                className="btn-3d-secondary px-3.5 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {exportingKey === 'ranking-pdf' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>Kurum &amp; Sınıf Sıralı Liste (A4 PDF)</span>
              </button>

              <button
                type="button"
                data-testid="omr-multi-all-zip-btn"
                disabled={exportingKey !== null}
                onClick={() => void handleDownloadAllZip()}
                className="btn-3d-secondary px-3.5 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {exportingKey === 'all-zip' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>Tüm Karne &amp; Veli PDF (ZIP)</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto border rounded-xl surface-card" style={{ borderColor: 'var(--border-subtle)' }}>
            <table className="w-full text-xs">
              <thead>
                <tr
                  className="border-b"
                  style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                >
                  <th className="py-2 px-2.5 text-left">Kurum Sıra</th>
                  <th className="py-2 px-2.5 text-left">Sınıf Sıra</th>
                  <th className="py-2 px-2.5 text-left">Öğrenci</th>
                  <th className="py-2 px-2.5 text-left">Sınıf</th>
                  <th className="py-2 px-2.5 text-right">D / Y / B</th>
                  <th className="py-2 px-2.5 text-right">Net</th>
                  <th className="py-2 px-2.5 text-right">Puan</th>
                  <th className="py-2 px-2.5 text-left">Öncelikli Konu Eksikleri</th>
                  <th className="py-2 px-2.5 text-right">Karne &amp; Veli Paylaşımı</th>
                </tr>
              </thead>
              <tbody>
                {batchResult.entries.map((entry) => {
                  const row = entry.rankedRow;
                  const topGaps = [...entry.analysis.topicGaps]
                    .sort((a, b) => a.masteryPct - b.masteryPct)
                    .filter((t) => t.status !== 'Tam Hakimiyet')
                    .slice(0, 2)
                    .map((t) => `${t.subject}: ${t.topic}`)
                    .join(', ');
                  const waHref = buildCohortWhatsAppHref(
                    '',
                    buildCohortParentWhatsAppMessage({
                      row,
                      totalCount: batchResult.summary.participantCount,
                      config: buildCohortPdfConfig(),
                      summary: batchResult.summary,
                      academyName: institutionName,
                    })
                  );

                  return (
                    <tr
                      key={entry.itemId}
                      data-testid={`omr-multi-ranked-row-${row.rank}`}
                      className="border-b last:border-b-0"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <td className="py-2.5 px-2.5 font-mono-num font-extrabold whitespace-nowrap">
                        <span
                          className={
                            entry.top3AcademyBadge === 1
                              ? 'text-amber-600 dark:text-amber-400'
                              : entry.top3AcademyBadge === 2
                                ? 'text-slate-600 dark:text-slate-300'
                                : entry.top3AcademyBadge === 3
                                  ? 'text-orange-700 dark:text-orange-400'
                                  : ''
                          }
                        >
                          {row.rank}. / {batchResult.summary.participantCount}
                        </span>
                      </td>
                      <td className="py-2.5 px-2.5 font-mono-num font-bold whitespace-nowrap">
                        {row.classRank ?? 1}. / {row.classSize ?? 1}
                      </td>
                      <td className="py-2.5 px-2.5 font-bold">
                        <div className="whitespace-nowrap">{entry.studentName}</div>
                        <div className="text-[10px] font-mono-num font-normal whitespace-nowrap" style={{ color: 'var(--text-secondary)' }}>
                          No: {entry.studentNumber8} · {entry.bookletCode}
                        </div>
                      </td>
                      <td className="py-2.5 px-2.5 font-semibold whitespace-nowrap">{entry.classroom}</td>
                      <td className="py-2.5 px-2.5 text-right font-mono-num whitespace-nowrap">
                        {row.correct}D · {row.wrong}Y · {row.blank}B
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono-num font-bold whitespace-nowrap">
                        {row.net.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono-num font-extrabold whitespace-nowrap" style={{ color: 'var(--accent-primary)' }}>
                        {row.score.toFixed(1)}
                      </td>
                      <td className="py-2.5 px-2.5 max-w-[190px] text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        <span className="line-clamp-2">{topGaps || 'Kazanım eksiği görülmedi'}</span>
                      </td>
                      <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex flex-nowrap items-center justify-end gap-1">
                          {onOpenStudentInKarne && (
                            <button
                              type="button"
                              onClick={() => onOpenStudentInKarne(entry.persistedRecord)}
                              className="btn-3d-secondary px-2 py-1 rounded text-[11px] font-bold cursor-pointer whitespace-nowrap"
                            >
                              Karneye Aç
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={exportingKey !== null}
                            onClick={() => void handleDownloadSingleParentPdf(entry)}
                            className="btn-3d px-2 py-1 rounded text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                          >
                            <FileDown className="w-3 h-3" aria-hidden="true" />
                            <span>Veli PDF</span>
                          </button>
                          <button
                            type="button"
                            disabled={exportingKey !== null}
                            onClick={() => void handleDownloadSingleKarnePdf(entry)}
                            className="btn-3d-secondary px-2 py-1 rounded text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                          >
                            <FileText className="w-3 h-3" aria-hidden="true" />
                            <span>Karne</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleCopyWhatsApp(entry)}
                            aria-label={`${entry.studentName} WhatsApp mesajını kopyala`}
                            className="btn-3d-secondary px-2 py-1 rounded text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            {copiedRowId === entry.itemId ? (
                              <Check className="w-3 h-3 text-emerald-600" aria-hidden="true" />
                            ) : (
                              <Copy className="w-3 h-3" aria-hidden="true" />
                            )}
                          </button>
                          <a
                            href={waHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`${entry.studentName} WhatsApp ile paylaş`}
                            className="px-2 py-1 rounded text-[11px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center"
                          >
                            <Send className="w-3 h-3" aria-hidden="true" />
                          </a>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
