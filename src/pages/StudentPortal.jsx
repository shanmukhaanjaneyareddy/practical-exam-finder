import { useEffect, useRef, useState } from 'react';
import { toPng } from 'html-to-image';
import { QRCodeSVG } from 'qrcode.react';
import { supabase } from '../lib/supabase';
import { getCollegeName } from '../utils/excelParser';

export default function StudentPortal() {
  const [ht, setHt] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [showInstructions, setShowInstructions] = useState(false);
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const cardRef = useRef(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const urlHt = params.get('ht');
    if (urlHt && urlHt.trim()) {
      const cleaned = urlHt.trim().toUpperCase().replace(/\s+/g, '');
      setHt(cleaned);
      fetchSchedule(cleaned);
    }
  }, []);

  async function fetchSchedule(queryHT) {
    if (!queryHT) return;
    setLoading(true);
    setError('');
    setResult(null);

    try {
      const { data, error: dbErr } = await supabase
        .from('exam_records')
        .select('*, datasets(id, title, file_name, latest_exam_date)')
        .eq('ht', queryHT);

      if (dbErr) throw dbErr;
      if (!data || data.length === 0) {
        setError(`No practical exam schedule found for Hall Ticket Number: ${queryHT}`);
        return;
      }

      const byDataset = {};
      data.forEach(row => {
        if (!byDataset[row.dataset_id]) {
          byDataset[row.dataset_id] = {
            dataset: row.datasets,
            records: [],
            maxScore: row.datasets?.latest_exam_date || 0
          };
        }
        byDataset[row.dataset_id].records.push(row);
        if (row.exam_timestamp > byDataset[row.dataset_id].maxScore) {
          byDataset[row.dataset_id].maxScore = row.exam_timestamp;
        }
      });

      const best = Object.values(byDataset).sort((a, b) => b.maxScore - a.maxScore)[0];
      best.records.sort((a, b) => (a.exam_timestamp || 0) - (b.exam_timestamp || 0));

            const collegeCode = queryHT.slice(2, 5);
      let collegeName = getCollegeName(queryHT);
      const { data: codeRow } = await supabase
        .from('college_codes')
        .select('college_name, exam_title')
        .eq('code', collegeCode)
        .maybeSingle();
      if (codeRow?.college_name) {
        collegeName = codeRow.college_name;
      }
      const isRaja = collegeCode === '139' || /raja/i.test(collegeName);

      // Use the exact title from the uploaded dataset on the second line
      // Line 2: use the exact title from the uploaded dataset untouched
      const displayTitle = (codeRow?.exam_title || '').trim() || best.dataset.title;


      setResult({
        ht: queryHT,
        collegeName,
        collegeCode,
        isRaja,
        title: displayTitle,
        group: [...new Set(best.records.map(r => r.student_group))].join(', '),
        sheetName: best.records[0].sheet_name || best.dataset.file_name,
        records: best.records
      });

      const newUrl = `${window.location.pathname}?ht=${encodeURIComponent(queryHT)}`;
      window.history.replaceState({}, '', newUrl);
    } catch (err) {
      setError('Failed to fetch schedule: ' + err.message);
    } finally {
      setLoading(false);
    }
  }

  function handleSearch(e) {
    e.preventDefault();
    const queryHT = ht.trim().toUpperCase().replace(/\s+/g, '');
    fetchSchedule(queryHT);
  }

  function handleClear() {
    setHt('');
    setResult(null);
    setError('');
    setCopied(false);
    window.history.replaceState({}, '', window.location.pathname);
  }

  function getShareUrl() {
    if (!result) return window.location.href;
    return `${window.location.origin}/?ht=${encodeURIComponent(result.ht)}`;
  }

  async function handleCopyLink() {
    try {
      await navigator.clipboard.writeText(getShareUrl());
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      prompt('Copy this link:', getShareUrl());
    }
  }

  async function handleWhatsAppShare() {
    if (!result || !cardRef.current) return;
    const url = getShareUrl();
    const formattedCollege = result.collegeCode && !result.collegeName?.includes(`(${result.collegeCode})`) ? `${result.collegeCode && !String(result.collegeName || "").includes(`(${result.collegeCode})`) ? `${result.collegeName} (${result.collegeCode})` : result.collegeName}` : result.collegeName;
    const text = `Practical Exam Schedule for ${result.ht} (${formattedCollege}):\n${url}`;
    const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    const waUrl = isMobile
      ? `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`
      : `https://web.whatsapp.com/send?text=${encodeURIComponent(text)}`;

    // Open WhatsApp Web immediately on desktop so browser popup blockers don't block it after await
    let waWindow = null;
    if (!isMobile) {
      waWindow = window.open(waUrl, '_blank', 'noopener,noreferrer');
    }

    try {
      const dataUrl = await toPng(cardRef.current, {
        cacheBust: true,
        pixelRatio: 2,
        width: 900,
        backgroundColor: '#eef2ff',
        style: { margin: '0', padding: '24px' },
        filter: (node) => !node.classList?.contains('no-capture')
      });

      const res = await fetch(dataUrl);
      const blob = await res.blob();
      const imageFile = new File([blob], `Practical_Schedule_${result.ht}.png`, {
        type: 'image/png'
      });

      // Mobile: native share sheet with PNG + link
      if (isMobile && navigator.canShare && navigator.canShare({ files: [imageFile] })) {
        await navigator.share({
          files: [imageFile],
          title: `Practical Schedule - ${result.ht}`,
          text
        });
        return;
      }

      // Desktop: copy PNG to clipboard so user can press Ctrl+V in WhatsApp Web
      let copiedToClipboard = false;
      if (navigator.clipboard && window.ClipboardItem) {
        try {
          await navigator.clipboard.write([
            new window.ClipboardItem({ 'image/png': blob })
          ]);
          copiedToClipboard = true;
        } catch (_) {
          copiedToClipboard = false;
        }
      }

      // Fallback download if clipboard copy was blocked
      if (!copiedToClipboard) {
        const dl = document.createElement('a');
        dl.href = dataUrl;
        dl.download = `Practical_Schedule_${result.ht}.png`;
        dl.click();
      }

      // If mobile didn't support native file share, open WhatsApp link
      if (isMobile) {
        window.open(waUrl, '_blank', 'noopener,noreferrer');
      } else if (!waWindow) {
        window.location.href = waUrl;
      }
    } catch (err) {
      if (err?.name !== 'AbortError' && isMobile) {
        window.open(waUrl, '_blank', 'noopener,noreferrer');
      }
    }
  }

  async function handleDownloadImage() {
    if (!cardRef.current || !result) return;
    setDownloading(true);
    try {
      const dataUrl = await toPng(cardRef.current, {
        cacheBust: true,
        pixelRatio: 2,
        backgroundColor: '#eef2ff',
        width: 900,
        style: {
          margin: '0',
          padding: '24px'
        },
        filter: (node) => !node.classList?.contains('no-capture')
      });
      const link = document.createElement('a');
      link.download = `Practical_Schedule_${result.ht}.png`;
      link.href = dataUrl;
      link.click();
    } catch (err) {
      alert('Could not generate image: ' + err.message);
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50/40 to-indigo-50/40 flex flex-col">
      {/* Header */}
      <header className="bg-gradient-to-r from-indigo-950 via-indigo-900 to-blue-800 text-white py-6 px-4 shadow-lg print:hidden">
        <div className="max-w-4xl mx-auto flex flex-col sm:flex-row items-center justify-center gap-4 text-center sm:text-left">
          <img
            src="/aditya-logo.webp"
            alt="Aditya Logo"
            className="h-16 w-auto bg-white rounded-xl p-1.5 shadow-md object-contain"
          />
          <div>
            <h1 className="text-2xl md:text-3xl font-bold tracking-tight">ADITYA DEGREE COLLEGES</h1>
            <p className="text-blue-100 text-sm mt-0.5">
              Practical Examination Schedule Portal
            </p>
          </div>
        </div>
      </header>

      <main className="max-w-4xl w-full mx-auto px-4 py-8 md:py-10 flex-1 print:py-0 print:px-0 print:max-w-none">
        {/* Search Card */}
        <div className="bg-white/95 backdrop-blur rounded-2xl shadow-md border border-slate-200/80 p-6 md:p-8 transition-all print:hidden">
          <div className="flex items-center justify-between gap-2 mb-2">
            <h2 className="text-lg font-bold text-slate-900">Find Your Practical Exam Schedule</h2>
          </div>
          <p className="text-sm text-slate-500 mb-5">
            Enter your Hall Ticket Number to view your group, assigned practical subjects, dates, timings, and batch details.
          </p>

          <form onSubmit={handleSearch} className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={ht}
              onChange={(e) => setHt(e.target.value)}
              placeholder="Enter Hall Ticket Number"
              required
              className="flex-1 px-4 py-3.5 rounded-xl border border-slate-300 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none uppercase text-base font-medium tracking-wide transition"
            />
            <button
              type="submit"
              disabled={loading}
              className="px-7 py-3.5 bg-indigo-700 hover:bg-indigo-800 active:scale-[0.98] text-white font-semibold rounded-xl shadow-sm transition disabled:opacity-50"
            >
              {loading ? 'Searching...' : 'Get Schedule'}
            </button>
          </form>

          {error && (
            <div className="mt-4 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm font-medium">
              {error}
            </div>
          )}
        </div>

        {/* Result Area (Outer wrapper gives downloaded PNG a clean frame) */}
        {result && (
          <div className="mt-8 rounded-3xl bg-gradient-to-br from-indigo-50 via-white to-blue-50 p-3 sm:p-5 shadow-xl border border-indigo-100/80 print:mt-0 print:p-0 print:bg-white print:shadow-none print:border-0 print:rounded-none">
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm print:shadow-none print:border-slate-300 print:rounded-none">
              {/* Styled Banner Header */}
              <div className="bg-gradient-to-r from-indigo-950 via-indigo-900 to-blue-800 px-6 py-5 flex flex-col sm:flex-row items-center gap-4 text-center sm:text-left print:[print-color-adjust:exact] print:[-webkit-print-color-adjust:exact]">
                <img
                  src="/aditya-logo.webp"
                  alt="Aditya Logo"
                  className="h-14 w-auto bg-white rounded-xl p-1.5 shadow-md object-contain shrink-0 print:shadow-none print:border print:border-slate-200"
                />
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-widest text-blue-100 print:text-white">
                    {result.collegeCode && !result.collegeName?.includes(`(${result.collegeCode})`) ? `${result.collegeCode && !String(result.collegeName || "").includes(`(${result.collegeCode})`) ? `${result.collegeName} (${result.collegeCode})` : result.collegeName}` : result.collegeName}
                  </p>
                  <h3 className="text-base md:text-lg font-bold text-white mt-0.5 leading-snug print:text-white">
                    {result.title}
                  </h3>
                </div>
              </div>

              {/* Action Bar (excluded from image download & print) */}
              <div className="no-capture print:hidden flex flex-wrap items-center gap-2 px-6 py-3 bg-slate-50/70 border-b border-slate-200">
                <button
                  type="button"
                  onClick={handleDownloadImage}
                  disabled={downloading}
                  className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold transition disabled:opacity-50"
                >
                  {downloading ? 'Saving...' : 'Download Image'}
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3.5 py-2 bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 rounded-lg text-xs font-semibold transition"
                >
                  Print / Save PDF
                </button>
                <button
                  type="button"
                  onClick={handleWhatsAppShare}
                  className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold transition"
                >
                  Share
                </button>
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="px-3.5 py-2 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 rounded-lg text-xs font-semibold transition"
                >
                  {copied ? 'Link Copied!' : 'Copy Direct Link'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowInstructions(true)}
                  className="no-capture print:hidden ml-auto text-blue-600 hover:text-blue-800 hover:underline text-xs sm:text-sm font-semibold transition cursor-pointer"
                >
                  Instructions
                </button>
              </div>

              {/* Summary Strip */}
              <div className="flex flex-row items-center justify-between gap-3 sm:gap-4 px-4 sm:px-6 py-5 border-b border-slate-200 bg-indigo-50/30 print:bg-white">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 flex-1 min-w-0">
                  <div>
                    <span className="text-[11px] text-slate-500 uppercase font-semibold tracking-wider">Hall Ticket Number</span>
                    <p className="text-base font-bold text-slate-900 mt-0.5 tracking-wide">{result.ht}</p>
                  </div>
                  <div>
                    <span className="text-[11px] text-slate-500 uppercase font-semibold tracking-wider">Group</span>
                    <p className="text-base font-bold text-indigo-700 mt-0.5 print:text-slate-900">{result.group}</p>
                  </div>
                  <div>
                    <span className="text-[11px] text-slate-500 uppercase font-semibold tracking-wider">Total Subjects</span>
                    <p className="text-base font-bold text-slate-900 mt-0.5">{result.records.length}</p>
                  </div>
                </div>
                <div className="flex flex-col items-center shrink-0 bg-white p-2 rounded-xl border border-slate-200 shadow-xs">
                  <QRCodeSVG value={result.ht} size={96} level="M" />
                </div>
              </div>

              {/* Mobile Stacked Cards */}
              <div className="md:hidden print:hidden divide-y divide-slate-200">
                {result.records.map((r, i) => (
                  <div key={r.id || i} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-bold text-slate-900 text-sm leading-snug">
                        {i + 1}. {r.subject_display}
                      </p>
                      <span className="shrink-0 bg-indigo-100 text-indigo-800 font-semibold text-[11px] px-2.5 py-0.5 rounded-full print:bg-indigo-100 print:text-indigo-800 print:border-0 batch-pill">
                        {r.batch}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                      <span><strong>Date:</strong> {r.exam_date}</span>
                      <span><strong>Time:</strong> {r.exam_time}</span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop, Image & Print Table */}
              <div className="hidden md:block print:block overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-100 text-slate-600 text-xs uppercase tracking-wider">
                    <tr>
                      <th className="py-3.5 px-6 font-semibold">#</th>
                      <th className="py-3.5 px-6 font-semibold">Practical Subject</th>
                      <th className="py-3.5 px-6 font-semibold">Date</th>
                      <th className="py-3.5 px-6 font-semibold">Timing</th>
                      <th className="py-3.5 px-6 font-semibold">Batch</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {result.records.map((r, i) => (
                      <tr key={r.id || i} className="hover:bg-indigo-50/40 transition-colors">
                        <td className="py-4 px-6 text-slate-500 font-medium">{i + 1}</td>
                        <td className="py-4 px-6 font-semibold text-slate-900">{r.subject_display}</td>
                        <td className="py-4 px-6 text-slate-700 whitespace-nowrap font-medium">{r.exam_date}</td>
                        <td className="py-4 px-6 text-slate-700 whitespace-nowrap">{r.exam_time}</td>
                        <td className="py-4 px-6">
                          <span className="inline-block bg-indigo-100 text-indigo-800 print:bg-indigo-100 print:text-indigo-800 font-semibold text-xs px-3 py-1 rounded-full print:bg-transparent print:border-0 print:text-slate-900 print:bg-indigo-100 print:text-indigo-800 print:border-0 batch-pill">
                            {r.batch}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {/* Instructions Footer (Visible on Print / PDF) */}
                <div className="hidden print:block px-6 py-3 bg-white border-t border-slate-300">
                  <p className="text-[11px] font-bold text-slate-800 mb-1.5">
                    Every student must attend the practicals as per the timetable with the following:
                  </p>
                  <div className="grid grid-cols-2 border border-slate-400 rounded-md overflow-hidden text-[11px] text-slate-800">
                    <div className="p-2.5 border-r border-slate-400 space-y-1">
                      <div>1. Record</div>
                      <div>2. No-Due Certificate</div>
                      <div>3. Uniform</div>
                      <div>4. ID Card</div>
                    </div>
                    <div className="p-2.5 space-y-1">
                      <div>5. Shoes</div>
                      <div>6. Clean Shave (for boys)</div>
                      <div>7. Shirt Tucked In (for boys)</div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Clean Footer (visible in Downloaded Image & Print) */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-6 py-3 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-500">
                <span className="font-semibold text-slate-600">
                  {result.collegeCode && !result.collegeName?.includes(`(${result.collegeCode})`) ? `${result.collegeCode && !String(result.collegeName || "").includes(`(${result.collegeCode})`) ? `${result.collegeName} (${result.collegeCode})` : result.collegeName}` : result.collegeName}
                </span>
                <span>Generated on {new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</span>
              </div>
            </div>
          </div>
        )}
        {/* Hidden Fixed-Width Desktop Card for Consistent Image Downloads */}
        {result && (
          <div style={{ position: 'fixed', left: '-9999px', top: 0, width: '900px', pointerEvents: 'none' }} aria-hidden="true">
            <div ref={cardRef} className="rounded-3xl bg-gradient-to-br from-indigo-50 via-white to-blue-50 p-5 border border-indigo-100/80">
              <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
                <div className="bg-gradient-to-r from-indigo-950 via-indigo-900 to-blue-800 px-6 py-5 flex items-center gap-4 text-left">
                  <img
                    src="/aditya-logo.webp"
                    alt="Aditya Logo"
                    className="h-14 w-auto bg-white rounded-xl p-1.5 shadow-md object-contain shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold uppercase tracking-widest text-blue-100">
                      {result.collegeCode && !result.collegeName?.includes(`(${result.collegeCode})`) ? `${result.collegeCode && !String(result.collegeName || "").includes(`(${result.collegeCode})`) ? `${result.collegeName} (${result.collegeCode})` : result.collegeName}` : result.collegeName}
                    </p>
                    <h3 className="text-lg font-bold text-white mt-0.5 leading-snug">
                      {result.title}
                    </h3>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-6 px-6 py-5 border-b border-slate-200 bg-indigo-50/30">
                  <div className="grid grid-cols-3 gap-4 flex-1">
                    <div>
                      <span className="text-[11px] text-slate-500 uppercase font-semibold tracking-wider">Hall Ticket Number</span>
                      <p className="text-base font-bold text-slate-900 mt-0.5 tracking-wide">{result.ht}</p>
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-500 uppercase font-semibold tracking-wider">Group</span>
                      <p className="text-base font-bold text-indigo-700 mt-0.5">{result.group}</p>
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-500 uppercase font-semibold tracking-wider">Total Subjects</span>
                      <p className="text-base font-bold text-slate-900 mt-0.5">{result.records.length}</p>
                    </div>
                  </div>
                  <div className="flex flex-col items-center shrink-0 bg-white p-2 rounded-xl border border-slate-200">
                    <QRCodeSVG value={result.ht} size={96} level="M" />
                  </div>
                </div>

                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-100 text-slate-600 text-xs uppercase tracking-wider">
                    <tr>
                      <th className="py-3.5 px-6 font-semibold">#</th>
                      <th className="py-3.5 px-6 font-semibold">Practical Subject</th>
                      <th className="py-3.5 px-6 font-semibold">Date</th>
                      <th className="py-3.5 px-6 font-semibold">Timing</th>
                      <th className="py-3.5 px-6 font-semibold">Batch</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {result.records.map((r, i) => (
                      <tr key={r.id || i}>
                        <td className="py-4 px-6 text-slate-500 font-medium">{i + 1}</td>
                        <td className="py-4 px-6 font-semibold text-slate-900">{r.subject_display}</td>
                        <td className="py-4 px-6 text-slate-700 whitespace-nowrap font-medium">{r.exam_date}</td>
                        <td className="py-4 px-6 text-slate-700 whitespace-nowrap">{r.exam_time}</td>
                        <td className="py-4 px-6">
                          <span className="inline-block bg-indigo-100 text-indigo-800 print:bg-indigo-100 print:text-indigo-800 font-semibold text-xs px-3 py-1 rounded-full print:bg-indigo-100 print:text-indigo-800 print:border-0 batch-pill">
                            {r.batch}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {/* Instructions Footer (Visible on Downloaded / Shared Image) */}
                <div className="px-6 py-3 bg-white border-t border-slate-300">
                  <p className="text-[11px] font-bold text-slate-800 mb-1.5">
                    Every student must attend the practicals as per the timetable with the following:
                  </p>
                  <div className="grid grid-cols-2 border border-slate-400 rounded-md overflow-hidden text-[11px] text-slate-800">
                    <div className="p-2.5 border-r border-slate-400 space-y-1">
                      <div>1. Record</div>
                      <div>2. No-Due Certificate</div>
                      <div>3. Uniform</div>
                      <div>4. ID Card</div>
                    </div>
                    <div className="p-2.5 space-y-1">
                      <div>5. Shoes</div>
                      <div>6. Clean Shave (for boys)</div>
                      <div>7. Shirt Tucked In (for boys)</div>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 px-6 py-3 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-500">
                  <span className="font-semibold text-slate-600">
                    {result.collegeCode && !result.collegeName?.includes(`(${result.collegeCode})`) ? `${result.collegeCode && !String(result.collegeName || "").includes(`(${result.collegeCode})`) ? `${result.collegeName} (${result.collegeCode})` : result.collegeName}` : result.collegeName}
                  </span>
                  <span>Generated on {new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</span>
                </div>
              </div>
            </div>
          </div>
        )}
        {/* Instructions Modal Popup */}
        {showInstructions && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 print:hidden"
            onClick={() => setShowInstructions(false)}
          >
            <div
              className="relative w-full max-w-md bg-white rounded-2xl shadow-xl border border-slate-200 p-6"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => setShowInstructions(false)}
                aria-label="Close instructions"
                className="absolute top-3.5 right-3.5 w-8 h-8 flex items-center justify-center rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold text-lg cursor-pointer"
              >
                &times;
              </button>
              <h3 className="text-lg font-bold text-indigo-950 mb-2">
                Instructions
              </h3>
              <p className="text-sm font-semibold text-slate-700 mb-3">
                Every student must attend the practicals as per the timetable with the following:
              </p>
              <ol className="list-decimal list-inside space-y-1.5 text-sm text-slate-800">
                <li>Record</li>
                <li>No-Due Certificate</li>
                <li>Uniform</li>
                <li>ID Card</li>
                <li>Shoes</li>
                <li>Clean Shave (for boys)</li>
                <li>Shirt Tucked In (for boys)</li>
              </ol>
            </div>
          </div>
        )}
      </main>

      <footer className="py-4 text-center text-xs text-slate-400 print:hidden">
        &copy; {new Date().getFullYear()} Aditya Degree Colleges. All rights reserved.
      </footer>
    </div>
  );
}