import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { parseWorkbookFile, formatSubjectDisplay } from '../utils/excelParser';

export default function AdminDashboard() {
  const navigate = useNavigate();
  const [admin, setAdmin] = useState(null);
  const [datasets, setDatasets] = useState([]);
  const [customTitle, setCustomTitle] = useState('');
  const [pendingUpload, setPendingUpload] = useState(null);
  const [pendingRawFile, setPendingRawFile] = useState(null);
  const [fullForms, setFullForms] = useState({});
  const [status, setStatus] = useState({ type: '', text: '' });
  const [publishing, setPublishing] = useState(false);

  // Edit existing dataset details / full forms
  const [editingDataset, setEditingDataset] = useState(null);
  const [editTitle, setEditTitle] = useState('');
  const [editFullForms, setEditFullForms] = useState({});
  const [editCollegeCodes, setEditCollegeCodes] = useState([]);
  const [editCollegeCodeMap, setEditCollegeCodeMap] = useState({});
  const [editCollegeExamTitleMap, setEditCollegeExamTitleMap] = useState({});
  const [savingEdit, setSavingEdit] = useState(false);

  // Replace existing dataset
  const [replacingDataset, setReplacingDataset] = useState(null);
  const [replaceUpload, setReplaceUpload] = useState(null);
  const [replaceRawFile, setReplaceRawFile] = useState(null);
  const [replaceFullForms, setReplaceFullForms] = useState({});
  const [savingReplace, setSavingReplace] = useState(false);

  // Quick Preview & Batch-wise CSV Export
  const [previewDatasetId, setPreviewDatasetId] = useState('');
  const [previewRecords, setPreviewRecords] = useState([]);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [filterHt, setFilterHt] = useState('');
  const [filterGroup, setFilterGroup] = useState('');
  const [filterDate, setFilterDate] = useState('');
  const [previewPage, setPreviewPage] = useState(0);
  const PREVIEW_PAGE_SIZE = 100;

  // Admin credentials update
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [detectedCodes, setDetectedCodes] = useState([]);
  const [collegeCodeMap, setCollegeCodeMap] = useState({});
  const [collegeExamTitleMap, setCollegeExamTitleMap] = useState({});

  useEffect(() => {
    const saved = localStorage.getItem('portal_admin_session');
    if (!saved) {
      navigate('/admin-portal');
      return;
    }
    const parsedAdmin = JSON.parse(saved);
    setAdmin(parsedAdmin);
    setNewEmail(parsedAdmin.email || '');
    setNewPassword(parsedAdmin.password || '');
    loadDatasets();
  }, [navigate]);

  useEffect(() => {
    if (!pendingUpload?.records?.length) {
      setDetectedCodes([]);
      setCollegeCodeMap({});
      return;
    }
    const codes = [...new Set(
      pendingUpload.records
        .map((r) => String(r.ht || '').slice(2, 5))
        .filter((c) => /^\d{3}$/.test(c))
    )];
    setDetectedCodes(codes);
    (async () => {
      if (codes.length === 0) return;
      const { data } = await supabase
        .from('college_codes')
        .select('code, college_name, exam_title')
        .in('code', codes);
      const map = {};
      const titleMap = {};
      codes.forEach((c) => { map[c] = ''; titleMap[c] = pendingUpload.title || ''; });
      (data || []).forEach((row) => {
        if (row.code && row.college_name) map[row.code] = row.college_name;
        if (row.code && row.exam_title) titleMap[row.code] = row.exam_title;
      });
      setCollegeCodeMap(map);
      setCollegeExamTitleMap(titleMap);
    })();
  }, [pendingUpload]);

      useEffect(() => {
    if (!editingDataset?.id) {
      setEditCollegeCodes([]);
      setEditCollegeCodeMap({});
      setEditCollegeExamTitleMap({});
      return;
    }
    (async () => {
      // Paginate through ALL rows in this dataset so no college code (like 139) is missed
      const allCodesSet = new Set();
      let from = 0;
      const pageSize = 1000;
      while (true) {
        const { data: recs, error } = await supabase
          .from('exam_records')
          .select('hall_ticket')
          .eq('dataset_id', editingDataset.id)
          .range(from, from + pageSize - 1);

        if (error || !recs || recs.length === 0) break;

        for (const r of recs) {
          const val = String(r.hall_ticket || '').trim();
          const code = val.slice(2, 5);
          if (/^\d{3}$/.test(code)) allCodesSet.add(code);
        }
        if (recs.length < pageSize) break;
        from += pageSize;
      }

      // Also check any (XXX) code in title or file name
      const titleMatches = `${editingDataset.title || ''} ${editingDataset.file_name || ''}`.match(/\((\d{3})\)/g) || [];
      titleMatches.forEach((m) => allCodesSet.add(m.replace(/[^\d]/g, '')));

      const allCodes = [...allCodesSet].sort();
      setEditCollegeCodes(allCodes);

      const map = {};
      const titleMap = {};
      allCodes.forEach((c) => {
        map[c] = '';
        titleMap[c] = editingDataset.title || '';
      });

      if (allCodes.length > 0) {
        const { data: known } = await supabase
          .from('college_codes')
          .select('code, college_name, exam_title')
          .in('code', allCodes);
        (known || []).forEach((row) => {
          if (row.code && row.college_name) map[row.code] = row.college_name;
          if (row.code && row.exam_title) titleMap[row.code] = row.exam_title;
        });
      }
      setEditCollegeCodeMap(map);
      setEditCollegeExamTitleMap(titleMap);
    })();
  }, [editingDataset]);

  async function loadDatasets() {
    const { data } = await supabase
      .from('datasets')
      .select('*')
      .eq('campus', (JSON.parse(localStorage.getItem('portal_admin_session') || '{}').campus || 'ADCRJY'))
      .order('created_at', { ascending: false });
    setDatasets(data || []);
    if (data && data.length > 0 && !previewDatasetId) {
      setPreviewDatasetId(data[0].id);
    }
  }

  function showStatus(text, type = 'info') {
    setStatus({ text, type });
  }

  // ==================== 1. NEW UPLOAD ====================
  async function handleFileSelect(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    showStatus('Analyzing Excel file...', 'info');
    try {
      const parsed = await parseWorkbookFile(file, customTitle);
      if (!parsed.records.length) {
        showStatus('No valid exam schedules found in this file.', 'error');
        return;
      }
      setPendingUpload(parsed);
      setPendingRawFile(file);
      const initialMap = {};
      parsed.uniqueSubjects.forEach((s) => {
        initialMap[s] = '';
      });
      setFullForms(initialMap);
      showStatus(
        `Analyzed ${parsed.records.length} student-subject entries. Enter optional full forms below, then click Publish Dataset.`,
        'info'
      );
    } catch (err) {
      showStatus('Error parsing file: ' + err.message, 'error');
    }
    e.target.value = '';
  }

  async function handlePublish() {
    if (!pendingUpload || !admin) return;
    setPublishing(true);
    showStatus('Publishing to Supabase...', 'info');

    try {
      let storedPath = null;
      if (pendingRawFile) {
        storedPath = `${Date.now()}_${pendingRawFile.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
        const { error: upErr } = await supabase.storage
          .from('exam-files')
          .upload(storedPath, pendingRawFile, { upsert: true });
        if (upErr) throw upErr;
      }

            for (const _c of detectedCodes) {
        const _cName = (collegeCodeMap[_c] || '').trim();
        if (_cName) {
          await supabase.from('college_codes').upsert({ code: _c, college_name: _cName, exam_title: (collegeExamTitleMap[_c] || pendingUpload.title || '').trim() || null }, { onConflict: 'code' });
        }
      }
      const { data: ds, error: dsErr } = await supabase
        .from('datasets')
        .insert({
          file_name: pendingUpload.fileName,
          title: pendingUpload.title,
          campus: (JSON.parse(localStorage.getItem('portal_admin_session') || '{}').campus || 'ADCRJY'),
          admin_email: (JSON.parse(localStorage.getItem('portal_admin_session') || '{}').email || 'adityaadmin@aditya.ac.in'),
          latest_exam_date: pendingUpload.maxTimestamp,
          latest_date_display: pendingUpload.latestDateDisplay,
          uploaded_by: admin.email,
          full_forms: fullForms,
          file_path: storedPath
        })
        .select()
        .single();

      if (dsErr) throw dsErr;

      const rowsToInsert = pendingUpload.records.map((r) => ({
        dataset_id: ds.id,
        ht: r.ht,
        student_group: r.student_group,
        subject_short: r.subject_short,
        subject_display: formatSubjectDisplay(r.subject_short, fullForms),
        exam_date: r.exam_date,
        exam_timestamp: r.exam_timestamp,
        exam_time: r.exam_time,
        batch: r.batch,
        sheet_name: r.sheet_name
      }));

      for (let i = 0; i < rowsToInsert.length; i += 500) {
        const { error: recErr } = await supabase
          .from('exam_records')
          .insert(rowsToInsert.slice(i, i + 500));
        if (recErr) throw recErr;
      }

      setPendingUpload(null);
      setPendingRawFile(null);
      setFullForms({});
      setCustomTitle('');
      showStatus(
        `Published "${ds.title}" with ${rowsToInsert.length} student-subject records.`,
        'success'
      );
      await loadDatasets();
    } catch (err) {
      showStatus('Publish failed: ' + err.message, 'error');
    } finally {
      setPublishing(false);
    }
  }

  // ==================== 2. EDIT DETAILS & FULL FORMS ====================
  async function openEditModal(ds) {
    setReplacingDataset(null);
    setReplaceUpload(null);
      setReplaceRawFile(null);
    setEditingDataset(ds);
    setEditTitle(ds.title || '');
    const savedForms = ds.full_forms && typeof ds.full_forms === 'object' ? { ...ds.full_forms } : {};

    const { data: recs } = await supabase
      .from('exam_records')
      .select('subject_short')
      .eq('dataset_id', ds.id);

    const uniqueShorts = [...new Set((recs || []).map((r) => r.subject_short))].sort();
    const mergedMap = { ...savedForms };
    uniqueShorts.forEach((sf) => {
      if (mergedMap[sf] === undefined) mergedMap[sf] = '';
    });
    setEditFullForms(mergedMap);
  }

  async function handleSaveEdit() {
    if (!editingDataset) return;
    setSavingEdit(true);
    showStatus('Saving updated title and full forms...', 'info');
    try {
      for (const _c of editCollegeCodes) {
        const _cName = (editCollegeCodeMap[_c] || '').trim();
        if (_cName) {
          const { error: _codeErr } = await supabase
            .from('college_codes')
            .upsert({ code: _c, college_name: _cName, exam_title: (editCollegeExamTitleMap[_c] || editTitle || '').trim() || null }, { onConflict: 'code' });
          if (_codeErr) {
            console.error('college_codes upsert failed:', _codeErr);
            alert('Failed to update college name for (' + _c + '): ' + _codeErr.message);
            return;
          }
        }
      }
      const { error: dsErr } = await supabase
        .from('datasets')
        .update({
          title: editTitle.trim() || editingDataset.title,
          full_forms: editFullForms
        })
        .eq('id', editingDataset.id);

      if (dsErr) throw dsErr;

      const shortKeys = Object.keys(editFullForms);
      for (const sf of shortKeys) {
        const displayVal = formatSubjectDisplay(sf, editFullForms);
        const { error: recErr } = await supabase
          .from('exam_records')
          .update({ subject_display: displayVal })
          .eq('dataset_id', editingDataset.id)
          .eq('subject_short', sf);
        if (recErr) throw recErr;
      }

      setEditingDataset(null);
      showStatus(`Updated details and full forms for "${editTitle.trim()}".`, 'success');
      await loadDatasets();
    } catch (err) {
      showStatus('Update failed: ' + err.message, 'error');
    } finally {
      setSavingEdit(false);
    }
  }

  // ==================== 3. REPLACE DATASET ====================
  function openReplaceModal(ds) {
    setEditingDataset(null);
    setReplacingDataset(ds);
    setReplaceUpload(null);
      setReplaceRawFile(null);
    setReplaceFullForms(ds.full_forms && typeof ds.full_forms === 'object' ? { ...ds.full_forms } : {});
  }

  async function handleReplaceFileSelect(e) {
    const file = e.target.files?.[0];
    if (!file || !replacingDataset) return;
    showStatus('Analyzing replacement Excel file...', 'info');
    try {
      const parsed = await parseWorkbookFile(file, replacingDataset.title);
      if (!parsed.records.length) {
        showStatus('No valid exam schedules found in the replacement file.', 'error');
        return;
      }

      const existingForms =
        replacingDataset.full_forms && typeof replacingDataset.full_forms === 'object'
          ? replacingDataset.full_forms
          : {};
      const mergedForms = {};
      parsed.uniqueSubjects.forEach((sf) => {
        mergedForms[sf] = existingForms[sf] || '';
      });

      setReplaceUpload(parsed);
      setReplaceRawFile(file);
      setReplaceFullForms(mergedForms);
      showStatus(
        `Ready to replace "${replacingDataset.title}" with ${parsed.records.length} records. Existing full forms were carried over automatically.`,
        'info'
      );
    } catch (err) {
      showStatus('Error parsing replacement file: ' + err.message, 'error');
    }
    e.target.value = '';
  }

  async function handleConfirmReplace() {
    if (!replacingDataset || !replaceUpload) return;
    setSavingReplace(true);
    showStatus('Replacing dataset records...', 'info');

    try {
      const { error: delErr } = await supabase
        .from('exam_records')
        .delete()
        .eq('dataset_id', replacingDataset.id);
      if (delErr) throw delErr;

      let newStoredPath = replacingDataset.file_path || null;
      if (replaceRawFile) {
        newStoredPath = `${Date.now()}_${replaceRawFile.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
        const { error: upErr } = await supabase.storage
          .from('exam-files')
          .upload(newStoredPath, replaceRawFile, { upsert: true });
        if (upErr) throw upErr;
      }

      const { error: dsErr } = await supabase
        .from('datasets')
        .update({
          file_name: replaceUpload.fileName,
          title: replaceUpload.title,
          latest_exam_date: replaceUpload.maxTimestamp,
          latest_date_display: replaceUpload.latestDateDisplay,
          full_forms: replaceFullForms,
          file_path: newStoredPath
        })
        .eq('id', replacingDataset.id);
      if (dsErr) throw dsErr;

      const rowsToInsert = replaceUpload.records.map((r) => ({
        dataset_id: replacingDataset.id,
        ht: r.ht,
        student_group: r.student_group,
        subject_short: r.subject_short,
        subject_display: formatSubjectDisplay(r.subject_short, replaceFullForms),
        exam_date: r.exam_date,
        exam_timestamp: r.exam_timestamp,
        exam_time: r.exam_time,
        batch: r.batch,
        sheet_name: r.sheet_name
      }));

      for (let i = 0; i < rowsToInsert.length; i += 500) {
        const { error: recErr } = await supabase
          .from('exam_records')
          .insert(rowsToInsert.slice(i, i + 500));
        if (recErr) throw recErr;
      }

      setReplacingDataset(null);
      setReplaceUpload(null);
      setReplaceRawFile(null);
      showStatus(
        `Replaced "${replaceUpload.title}" successfully with ${rowsToInsert.length} updated records.`,
        'success'
      );
      await loadDatasets();
    } catch (err) {
      showStatus('Replace failed: ' + err.message, 'error');
    } finally {
      setSavingReplace(false);
    }
  }

  // ==================== 4. QUICK PREVIEW & BATCH CSV EXPORT ====================
  async function handleLoadPreview() {
    if (!previewDatasetId) return;
    setLoadingPreview(true);
    try {
      let allRows = [];
      let from = 0;
      const pageSize = 1000;
      while (true) {
        const { data, error } = await supabase
          .from('exam_records')
          .select('*')
          .eq('dataset_id', previewDatasetId)
          .order('exam_timestamp', { ascending: true })
          .range(from, from + pageSize - 1);
        if (error) throw error;
        if (!data || data.length === 0) break;
        allRows = allRows.concat(data);
        if (data.length < pageSize) break;
        from += pageSize;
      }
      setPreviewRecords(allRows);
      setPreviewPage(0);
      setFilterHt('');
      setFilterGroup('');
      setFilterDate('');
      showStatus(`Loaded all ${allRows.length} records for preview and export.`, 'success');
    } catch (err) {
      showStatus('Failed to load preview: ' + err.message, 'error');
    } finally {
      setLoadingPreview(false);
    }
  }

  const filterOptions = useMemo(() => {
    const groups = [...new Set(previewRecords.map((r) => r.student_group))].sort();
    const subjects = [...new Set(previewRecords.map((r) => r.subject_short))].sort();
    const dates = [...new Set(previewRecords.map((r) => r.exam_date))];
    return { groups, subjects, dates };
  }, [previewRecords]);

  const filteredPreview = useMemo(() => {
    const qHt = filterHt.trim().toUpperCase();
    return previewRecords.filter((r) => {
      if (qHt && !r.ht.toUpperCase().includes(qHt)) return false;
      if (filterGroup && r.student_group !== filterGroup) return false;
      if (filterDate && r.exam_date !== filterDate) return false;
      return true;
    });
  }, [previewRecords, filterHt, filterGroup, filterDate]);

  function handleExportBatchCSV() {
    if (!filteredPreview.length) {
      showStatus('No records match the current filter to export.', 'error');
      return;
    }

    const sorted = [...filteredPreview].sort((a, b) => {
      if ((a.exam_timestamp || 0) !== (b.exam_timestamp || 0)) {
        return (a.exam_timestamp || 0) - (b.exam_timestamp || 0);
      }
      if (a.batch !== b.batch) return String(a.batch).localeCompare(String(b.batch));
      if (a.subject_short !== b.subject_short) return String(a.subject_short).localeCompare(String(b.subject_short));
      return String(a.ht).localeCompare(String(b.ht));
    });

    const escapeCsv = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const headers = ['Date', 'Timing', 'Batch', 'Subject', 'Hall Ticket', 'Group', 'Signature / Status'];
    const rows = sorted.map((r) => [
      escapeCsv(r.exam_date),
      escapeCsv(r.exam_time),
      escapeCsv(r.batch),
      escapeCsv(r.subject_display),
      escapeCsv(r.ht),
      escapeCsv(r.student_group),
      escapeCsv('')
    ].join(','));

    const csvContent = [headers.join(','), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Batch_Wise_Attendance_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  // ==================== 5. DELETE & CREDENTIALS ====================
  async function handleDownloadOriginal(ds) {
    if (!ds.file_path) {
      showStatus('No original file is stored for this dataset (uploaded before storage was enabled).', 'info');
      return;
    }
    try {
      const { data, error } = await supabase.storage
        .from('exam-files')
        .download(ds.file_path);
      if (error) throw error;
      const url = URL.createObjectURL(data);
      const link = document.createElement('a');
      link.href = url;
      link.download = ds.file_name || 'exam-file';
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      showStatus('Download failed: ' + err.message, 'error');
    }
  }

  async function handleDelete(id) {
    if (!confirm('Delete this dataset and all its student records?')) return;
    await supabase.from('datasets').delete().eq('id', id);
    if (editingDataset?.id === id) setEditingDataset(null);
    if (replacingDataset?.id === id) setReplacingDataset(null);
    if (previewDatasetId === id) {
      setPreviewDatasetId('');
      setPreviewRecords([]);
    }
    showStatus('Dataset deleted.', 'info');
    await loadDatasets();
  }

  async function handleUpdateCreds(e) {
    e.preventDefault();
    const { data, error } = await supabase
      .from('portal_admins')
      .update({ email: newEmail.trim(), password: newPassword })
      .eq('id', admin.id)
      .select()
      .maybeSingle();

    if (!error && data) {
      setAdmin(data);
      localStorage.setItem('portal_admin_session', JSON.stringify(data));
      showStatus('Admin credentials updated successfully.', 'success');
    } else {
      showStatus('Failed to update credentials: ' + (error?.message || 'Admin record not found.'), 'error');
    }
  }

  function logout() {
    localStorage.removeItem('portal_admin_session');
    navigate('/admin-portal');
  }

  const statusClasses =
    status.type === 'error'
      ? 'bg-red-50 border-red-200 text-red-700'
      : status.type === 'success'
      ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
      : 'bg-indigo-50 border-indigo-200 text-indigo-700';

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50/30 to-indigo-50/30">
      {/* Header */}
      <header className="bg-gradient-to-r from-indigo-950 via-slate-900 to-indigo-900 text-white px-6 py-4 shadow-md">
        <div className="max-w-6xl mx-auto flex justify-between items-center gap-4">
          <div className="flex items-center gap-3.5">
            <img
              src="/aditya-logo.webp"
              alt="Aditya Logo"
              className="h-12 w-auto bg-white rounded-xl p-1 shadow object-contain"
            />
            <div>
              <h1 className="text-lg md:text-xl font-bold tracking-tight">Admin Dashboard</h1>
              <p className="text-xs text-blue-200">Practical Examination Management</p>
            </div>
          </div>
          <button
            onClick={logout}
            className="px-4 py-2 bg-red-600 hover:bg-red-700 rounded-xl text-xs font-semibold transition shadow-sm"
          >
            Logout
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-8 space-y-8">
        {status.text && (
          <div className={`px-4 py-3 rounded-xl border text-sm font-medium flex justify-between items-center ${statusClasses}`}>
            <span>{status.text}</span>
            <button onClick={() => setStatus({ type: '', text: '' })} className="ml-4 text-xs font-bold opacity-70 hover:opacity-100">&times;</button>
          </div>
        )}

        {/* 1. Upload New Dataset */}
        <section className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">1. Upload & Analyze Excel Sheet</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Upload a new practical timetable Excel file, review subject full forms, and publish.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <input
              type="text"
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              placeholder="Optional: Custom Exam Title"
              className="px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleFileSelect}
              className="text-sm text-slate-600 file:mr-3 file:py-2.5 file:px-4 file:rounded-xl file:border-0 file:bg-indigo-50 file:text-indigo-700 file:font-semibold hover:file:bg-indigo-100 cursor-pointer"
            />
          </div>

          {pendingUpload && (
            <div className="mt-4 border border-indigo-200 bg-indigo-50/50 rounded-xl p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3">
                <div>
                  <h3 className="font-bold text-slate-900">2. Enter Optional Subject Full Forms</h3>
                  <p className="text-xs text-slate-600">
                    Leave blank to show only the short form. Filled items show as <strong>Full Form (Short Form)</strong>.
                  </p>
                </div>
                <div className="flex gap-2 shrink-0">
                  <button
                    onClick={() => setPendingUpload(null)}
                    className="px-4 py-2 bg-white border border-slate-300 text-slate-700 text-sm font-semibold rounded-lg hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handlePublish}
                    disabled={publishing}
                    className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold rounded-lg disabled:opacity-50"
                  >
                    {publishing ? 'Publishing...' : 'Publish Dataset'}
                  </button>
                </div>
              </div>

              {/* Editable Dataset Title & College Name(s) */}
              <div className="mb-4 space-y-3 bg-indigo-50/60 p-3.5 rounded-xl border border-indigo-100">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Dataset Title (displayed on line 2 of student result)
                  </label>
                  <input
                    type="text"
                    value={pendingUpload.title || ''}
                    onChange={(e) => setPendingUpload({ ...pendingUpload, title: e.target.value })}
                    placeholder="Enter dataset title"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                </div>
                {detectedCodes.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {detectedCodes.map((code) => (
                      <div key={code}>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          College Name for Code ({code})
                        </label>
                        <input
                          type="text"
                          value={collegeCodeMap[code] || ''}
                          onChange={(e) => setCollegeCodeMap((prev) => ({ ...prev, [code]: e.target.value }))}
                          placeholder={`Enter college name for (${code})`}
                          className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none mb-2"
                        />
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Exam Title for Code ({code})
                        </label>
                        <input
                          type="text"
                          value={collegeExamTitleMap[code] ?? ''}
                          onChange={(e) => setCollegeExamTitleMap((prev) => ({ ...prev, [code]: e.target.value }))}
                          placeholder={`Enter exam title for (${code})`}
                          className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-72 overflow-y-auto pr-1">
                {pendingUpload.uniqueSubjects.map((sf) => (
                  <div key={sf} className="flex items-center gap-2 bg-white p-2.5 rounded-lg border border-slate-200">
                    <span className="text-xs font-bold text-slate-700 w-24 shrink-0 truncate" title={sf}>{sf}</span>
                    <input
                      type="text"
                      placeholder={`Full form for ${sf} (optional)`}
                      value={fullForms[sf] || ''}
                      onChange={(e) => setFullForms((prev) => ({ ...prev, [sf]: e.target.value }))}
                      className="flex-1 text-xs px-2.5 py-1.5 border border-slate-300 rounded outline-none focus:ring-1 focus:ring-indigo-500"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* 2. Published Datasets */}
        <section className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex justify-between items-center">
            <h2 className="text-lg font-bold text-slate-900">Published Datasets ({datasets.length})</h2>
            <span className="text-xs text-slate-500">Edit full forms or replace with an updated sheet anytime</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                <tr>
                  <th className="py-3.5 px-6">Title / File</th>
                  <th className="py-3.5 px-6 whitespace-nowrap">Latest Exam Date</th>
                  <th className="py-3.5 px-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {datasets.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="py-8 text-center text-slate-400">
                      No datasets published yet.
                    </td>
                  </tr>
                ) : (
                  datasets.map((ds) => (
                    <tr key={ds.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-4 px-6">
                        <div className="font-semibold text-slate-900">{ds.title}</div>
                        <div className="text-xs text-slate-500 mt-0.5">{ds.file_name}</div>
                      </td>
                      <td className="py-4 px-6 text-slate-700 whitespace-nowrap font-medium">
                        {ds.latest_date_display}
                      </td>
                      <td className="py-4 px-6 text-right whitespace-nowrap space-x-2">
                        {ds.file_path && (
                          <button
                            onClick={() => handleDownloadOriginal(ds)}
                            className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold rounded-lg transition"
                          >
                            Download File
                          </button>
                        )}
                        <button
                          onClick={() => openEditModal(ds)}
                          className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold rounded-lg transition"
                        >
                          Edit Full Forms
                        </button>
                        <button
                          onClick={() => openReplaceModal(ds)}
                          className="px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-semibold rounded-lg transition"
                        >
                          Replace File
                        </button>
                        <button
                          onClick={() => handleDelete(ds.id)}
                          className="px-3 py-1.5 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold rounded-lg transition"
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Inline Edit Full Forms */}
        {editingDataset && (
          <section className="bg-white p-6 rounded-2xl border-2 border-indigo-300 shadow-md space-y-4">
            <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900">Edit Dataset Details & Full Forms</h3>
                <p className="text-xs text-slate-500">{editingDataset.file_name}</p>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => setEditingDataset(null)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg"
                >
                  Cancel
                </button>
                <button
                  onClick={handleSaveEdit}
                  disabled={savingEdit}
                  className="px-5 py-2 bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold rounded-lg disabled:opacity-50"
                >
                  {savingEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </div>

            
              {editCollegeCodes.length > 0 && (
                <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3">
                  {editCollegeCodes.map((code) => (
                    <div key={code}>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        College Name ({code})
                      </label>
                      <input
                        type="text"
                        value={editCollegeCodeMap[code] ?? ''}
                        onChange={(e) => setEditCollegeCodeMap((prev) => ({ ...prev, [code]: e.target.value }))}
                        placeholder={`Enter college name for (${code})`}
                        className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none mb-2"
                      />
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Exam Title ({code})
                      </label>
                      <input
                        type="text"
                        value={editCollegeExamTitleMap[code] ?? ''}
                        onChange={(e) => setEditCollegeExamTitleMap((prev) => ({ ...prev, [code]: e.target.value }))}
                        placeholder={`Enter exam title for (${code})`}
                        className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none"
                      />
                    </div>
                  ))}
                </div>
              )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-72 overflow-y-auto pr-1">
              {Object.keys(editFullForms).sort().map((sf) => (
                <div key={sf} className="flex items-center gap-2 bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                  <span className="text-xs font-bold text-slate-700 w-24 shrink-0 truncate" title={sf}>{sf}</span>
                  <input
                    type="text"
                    placeholder={`Full form for ${sf} (optional)`}
                    value={editFullForms[sf] || ''}
                    onChange={(e) => setEditFullForms((prev) => ({ ...prev, [sf]: e.target.value }))}
                    className="flex-1 text-xs px-2.5 py-1.5 bg-white border border-slate-300 rounded outline-none focus:ring-1 focus:ring-indigo-500"
                  />
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Inline Replace Dataset */}
        {replacingDataset && (
          <section className="bg-white p-6 rounded-2xl border-2 border-amber-300 shadow-md space-y-4">
            <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900">Replace Dataset File</h3>
                <p className="text-xs text-slate-600">
                  Replacing <strong>{replacingDataset.title}</strong>  existing full forms will be reused automatically.
                </p>
              </div>
              <button
                onClick={() => { setReplacingDataset(null); setReplaceUpload(null);
      setReplaceRawFile(null); }}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg self-start"
              >
                Cancel
              </button>
            </div>

            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleReplaceFileSelect}
              className="text-sm text-slate-600 file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:bg-amber-50 file:text-amber-800 file:font-semibold hover:file:bg-amber-100 cursor-pointer"
            />

            {replaceUpload && (
              <div className="space-y-4 pt-2 border-t border-amber-200">
                <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2">
                  <p className="text-xs font-medium text-slate-700">
                    Review carried-over full forms for <strong>{replaceUpload.fileName}</strong> ({replaceUpload.records.length} records):
                  </p>
                  <button
                    onClick={handleConfirmReplace}
                    disabled={savingReplace}
                    className="px-5 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold rounded-lg disabled:opacity-50"
                  >
                    {savingReplace ? 'Replacing...' : 'Confirm & Replace Dataset'}
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-64 overflow-y-auto pr-1">
                  {replaceUpload.uniqueSubjects.map((sf) => (
                    <div key={sf} className="flex items-center gap-2 bg-amber-50/40 p-2.5 rounded-lg border border-amber-200">
                      <span className="text-xs font-bold text-slate-700 w-24 shrink-0 truncate" title={sf}>{sf}</span>
                      <input
                        type="text"
                        placeholder={`Full form for ${sf} (optional)`}
                        value={replaceFullForms[sf] || ''}
                        onChange={(e) => setReplaceFullForms((prev) => ({ ...prev, [sf]: e.target.value }))}
                        className="flex-1 text-xs px-2.5 py-1.5 bg-white border border-slate-300 rounded outline-none focus:ring-1 focus:ring-amber-500"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {/* 3. Quick Student Search / Preview & Batch-wise CSV Export */}
        <section className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Quick Student Search & Batch-wise Export</h2>
              <p className="text-xs text-slate-500">
                Verify uploaded records by Hall Ticket, Group, or Date &mdash; and export attendance sheets as CSV.
              </p>
            </div>
            <button
              onClick={handleExportBatchCSV}
              disabled={!filteredPreview.length}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-xl transition disabled:opacity-40 shrink-0"
            >
              Export Batch-wise CSV
            </button>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <select
              value={previewDatasetId}
              onChange={(e) => setPreviewDatasetId(e.target.value)}
              className="flex-1 px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm bg-white outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="">Select a dataset...</option>
              {datasets.map((ds) => (
                <option key={ds.id} value={ds.id}>{ds.title} ({ds.latest_date_display})</option>
              ))}
            </select>
            <button
              onClick={handleLoadPreview}
              disabled={!previewDatasetId || loadingPreview}
              className="px-5 py-2.5 bg-indigo-700 hover:bg-indigo-800 text-white text-sm font-semibold rounded-xl transition disabled:opacity-50"
            >
              {loadingPreview ? 'Loading...' : 'Load Records'}
            </button>
          </div>

          {previewRecords.length > 0 && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
                <input
                  type="text"
                  value={filterHt}
                  onChange={(e) => { setFilterHt(e.target.value); setPreviewPage(0); }}
                  placeholder="Filter Hall Ticket..."
                  className="px-3 py-2 border border-slate-300 rounded-lg text-xs outline-none focus:ring-1 focus:ring-indigo-500 uppercase"
                />
                <select
                  value={filterGroup}
                  onChange={(e) => { setFilterGroup(e.target.value); setPreviewPage(0); }}
                  className="px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white outline-none"
                >
                  <option value="">All Groups</option>
                  {filterOptions.groups.map((g) => <option key={g} value={g}>{g}</option>)}
                </select>
                <select
                  value={filterDate}
                  onChange={(e) => { setFilterDate(e.target.value); setPreviewPage(0); }}
                  className="px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white outline-none"
                >
                  <option value="">All Dates</option>
                  {filterOptions.dates.map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
              </div>

              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-slate-500">
                  Showing <strong>{filteredPreview.length === 0 ? 0 : previewPage * PREVIEW_PAGE_SIZE + 1}–{Math.min((previewPage + 1) * PREVIEW_PAGE_SIZE, filteredPreview.length)}</strong> of <strong>{filteredPreview.length}</strong> matching records.
                </p>
                <button
                  type="button"
                  onClick={() => { setFilterHt(''); setFilterGroup(''); setFilterDate(''); setPreviewPage(0); }}
                  className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 hover:underline"
                >
                  Reset Filters
                </button>
              </div>

              <div className="overflow-x-auto max-h-80 border border-slate-200 rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600 uppercase sticky top-0">
                    <tr>
                      <th className="py-2.5 px-4">Hall Ticket</th>
                      <th className="py-2.5 px-4">Group</th>
                      <th className="py-2.5 px-4">Subject</th>
                      <th className="py-2.5 px-4">Date</th>
                      <th className="py-2.5 px-4">Timing</th>
                      <th className="py-2.5 px-4">Batch</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filteredPreview.slice(previewPage * PREVIEW_PAGE_SIZE, (previewPage + 1) * PREVIEW_PAGE_SIZE).map((r, i) => (
                      <tr key={`${r.id || ""}-${r.ht}-${r.subject_short}-${r.exam_date}-${r.batch}-${i}`} className="hover:bg-slate-50">
                        <td className="py-2 px-4 font-bold text-slate-900">{r.ht}</td>
                        <td className="py-2 px-4 text-slate-700">{r.student_group}</td>
                        <td className="py-2 px-4 text-slate-700">{r.subject_display}</td>
                        <td className="py-2 px-4 text-slate-700 whitespace-nowrap">{r.exam_date}</td>
                        <td className="py-2 px-4 text-slate-700 whitespace-nowrap">{r.exam_time}</td>
                        <td className="py-2 px-4 font-semibold text-indigo-700">{r.batch}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {filteredPreview.length > PREVIEW_PAGE_SIZE && (
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setPreviewPage((p) => Math.max(0, p - 1))}
                    disabled={previewPage === 0}
                    className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-lg transition disabled:opacity-40"
                  >
                    &larr; Previous 100
                  </button>
                  <span className="text-xs font-semibold text-slate-600">
                    Page {previewPage + 1} of {Math.ceil(filteredPreview.length / PREVIEW_PAGE_SIZE)}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPreviewPage((p) => p + 1)}
                    disabled={(previewPage + 1) * PREVIEW_PAGE_SIZE >= filteredPreview.length}
                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg transition disabled:opacity-40"
                  >
                    Next 100 &rarr;
                  </button>
                </div>
              )}
            </>
          )}
        </section>

        {/* 4. Admin Credentials Update */}
        <section className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
          <h2 className="text-lg font-bold text-slate-900 mb-1">Update Admin Credentials</h2>
          <p className="text-xs text-slate-500 mb-4">Change your login ID or password anytime.</p>
          <form onSubmit={handleUpdateCreds} className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
            <input
              type="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="New Admin Email"
              required
              className="px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New Password"
              required
              minLength={6}
              className="px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <button
              type="submit"
              className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold rounded-xl transition"
            >
              Save Credentials
            </button>
          </form>
        </section>
      </main>
    </div>
  );
}