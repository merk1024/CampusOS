import { useEffect, useState } from 'react';

import { api } from '../api';
import EmptyState from './EmptyState';
import StatusBanner from './StatusBanner';
import { confirmAction } from './appDialogService';

const COPY = {
  English: {
    bucket: { source: 'Source rows', campus: 'CampusOS rows', matched: 'Matched', mismatched: 'Mismatched', onlySource: 'Only in source', onlyCampus: 'Only in CampusOS' },
    integration: 'Integration',
    findings: (count) => `${count} finding(s)`,
    overviewError: 'Integration overview is unavailable',
    overviewErrorMessage: 'CampusOS could not load the integration overview right now.',
    subjectAnalyzed: 'Subject selection snapshot analyzed',
    subjectAnalyzedMessage: (selections, findings) => `CampusOS processed ${selections} external selections and found ${findings} issue(s) to review.`,
    subjectFailed: 'Subject selection analysis failed',
    subjectFailedMessage: 'CampusOS could not analyze the provided subject selection snapshot.',
    overrideConfirm: 'Apply the external snapshot to CampusOS? Course and enrollment records will be created or updated from the pasted data.',
    overrideConfirmLabel: 'Apply override',
    overrideDone: 'Manual override applied',
    overrideDoneMessage: (courses, selections) => `CampusOS updated ${courses} course record(s) and ${selections} selection record(s) from the external snapshot.`,
    overrideFailed: 'Manual override failed',
    overrideFailedMessage: 'CampusOS could not apply the subject selection override.',
    academicAnalyzed: 'Academic records snapshot analyzed',
    academicAnalyzedMessage: (grades, attendance) => `CampusOS compared ${grades} grades and ${attendance} attendance rows against the current portal data.`,
    academicFailed: 'Academic records analysis failed',
    academicFailedMessage: 'CampusOS could not analyze the grades and attendance snapshot.',
    eyebrow: 'Integration Layer',
    title: 'CampusOS Integration Center',
    intro: 'Run read-only snapshot analysis across subject selection, grades, and attendance systems, then apply safe admin overrides where CampusOS should absorb the external result.',
    students: 'Students', courses: 'Courses', enrollments: 'Enrollments', grades: 'Grades', attendance: 'Attendance',
    openFindings: 'Open integration findings',
    subjectTitle: 'Subject Selection Snapshot',
    subjectIntro: 'Use this with exports from systems that manage course selection and enrollment decisions.',
    sourceLabel: 'Source label',
    coursesCsv: 'Courses CSV / TSV',
    enrollmentsCsv: 'Selections / Enrollments CSV / TSV',
    loadExample: 'Load example',
    analyzing: 'Analyzing...',
    analyzeSnapshot: 'Analyze snapshot',
    applying: 'Applying override...',
    applyOverride: 'Apply manual override',
    externalCourses: 'external courses',
    externalSelections: 'external selections',
    pendingConflicts: 'pending conflicts',
    subjectFindings: 'Subject selection findings',
    noSubjectConflicts: 'No subject-selection conflicts',
    noSubjectConflictsBody: 'The current export lines up with CampusOS on the compared selection entities.',
    readOnly: 'Read-only integration',
    noSubjectSnapshot: 'No subject-selection snapshot analyzed yet',
    noSubjectSnapshotBody: 'Paste external course and enrollment exports, then run the analyzer to see how CampusOS lines up with the source system.',
    academicTitle: 'Grades and Attendance Snapshot',
    academicIntro: 'Use this with exports from academic record systems to compare grades and presence signals without writing into CampusOS.',
    gradesCsv: 'Grades CSV / TSV',
    attendanceCsv: 'Attendance CSV / TSV',
    analyzeAcademic: 'Analyze academic records',
    externalGrades: 'external grades',
    externalAttendance: 'external attendance',
    needsReview: 'records needing review',
    academicFindings: 'Academic record findings',
    noAcademicConflicts: 'No grades or attendance conflicts',
    noAcademicConflictsBody: 'CampusOS and the external academic record export currently line up on the compared fields.',
    noAcademicSnapshot: 'No academic-record snapshot analyzed yet',
    noAcademicSnapshotBody: 'Paste grades and attendance exports to compare external academic records against the current CampusOS view.',
    status: { match: 'match', mismatch: 'mismatch', only_in_source: 'only in source', only_in_campusos: 'only in CampusOS' }
  },
  Kyrgyz: {
    bucket: { source: 'Булактагы саптар', campus: 'CampusOS саптары', matched: 'Дал келди', mismatched: 'Дал келген жок', onlySource: 'Булакта гана', onlyCampus: 'CampusOSто гана' },
    integration: 'Интеграция',
    findings: (count) => `${count} табылга`,
    overviewError: 'Интеграция боюнча сереп жеткиликсиз',
    overviewErrorMessage: 'CampusOS азыр интеграция серебин жүктөй алган жок.',
    subjectAnalyzed: 'Предмет тандоо экспорту талдоодон өттү',
    subjectAnalyzedMessage: (selections, findings) => `CampusOS ${selections} тышкы тандоону иштетип, текшерүүгө ${findings} маселе тапты.`,
    subjectFailed: 'Предмет тандоону талдоо ишке ашкан жок',
    subjectFailedMessage: 'CampusOS берилген предмет тандоо экспортун талдай алган жок.',
    overrideConfirm: 'Тышкы экспортту CampusOSко колдоносузбу? Курстар жана каттоолор коюлган маалыматтардын негизинде түзүлөт же жаңыртылат.',
    overrideConfirmLabel: 'Колдонуу',
    overrideDone: 'Кол менен жаңыртуу аткарылды',
    overrideDoneMessage: (courses, selections) => `CampusOS тышкы экспорттон ${courses} курс жазуусун жана ${selections} тандоо жазуусун жаңыртты.`,
    overrideFailed: 'Кол менен жаңыртуу ишке ашкан жок',
    overrideFailedMessage: 'CampusOS предмет тандоо боюнча жаңыртууну колдоно алган жок.',
    academicAnalyzed: 'Окуу жазууларынын экспорту талдоодон өттү',
    academicAnalyzedMessage: (grades, attendance) => `CampusOS ${grades} бааны жана ${attendance} катышуу сабын порталдагы маалыматтар менен салыштырды.`,
    academicFailed: 'Окуу жазууларын талдоо ишке ашкан жок',
    academicFailedMessage: 'CampusOS баалар жана катышуу экспортун талдай алган жок.',
    eyebrow: 'Интеграция катмары',
    title: 'CampusOS интеграция борбору',
    intro: 'Предмет тандоо, баалар жана катышуу системаларынын экспортун окуу режиминде гана талдаңыз, андан кийин CampusOS тышкы жыйынтыкты кабыл алышы керек болгон жерде администратордун коопсуз жаңыртуусун колдонуңуз.',
    students: 'Студенттер', courses: 'Курстар', enrollments: 'Каттоолор', grades: 'Баалар', attendance: 'Катышуу',
    openFindings: 'Ачык интеграция табылгалары',
    subjectTitle: 'Предмет тандоо экспорту',
    subjectIntro: 'Курс тандоону жана каттоону башкарган системалардын экспорту менен колдонуңуз.',
    sourceLabel: 'Булактын аталышы',
    coursesCsv: 'Курстар, CSV / TSV',
    enrollmentsCsv: 'Тандоолор / каттоолор, CSV / TSV',
    loadExample: 'Мисалды жүктөө',
    analyzing: 'Талдоо жүрүүдө...',
    analyzeSnapshot: 'Экспортту талдоо',
    applying: 'Колдонулууда...',
    applyOverride: 'Кол менен жаңыртуу',
    externalCourses: 'тышкы курс',
    externalSelections: 'тышкы тандоо',
    pendingConflicts: 'чечиле элек карама-каршылык',
    subjectFindings: 'Предмет тандоо боюнча табылгалар',
    noSubjectConflicts: 'Предмет тандоодо карама-каршылык жок',
    noSubjectConflictsBody: 'Учурдагы экспорт салыштырылган жазуулар боюнча CampusOS менен дал келет.',
    readOnly: 'Окуу режиминдеги интеграция',
    noSubjectSnapshot: 'Предмет тандоо экспорту азырынча талдана элек',
    noSubjectSnapshotBody: 'Курстардын жана каттоолордун тышкы экспортун коюп, CampusOS булак система менен канчалык дал келерин көрүү үчүн талдоону иштетиңиз.',
    academicTitle: 'Баалар жана катышуу экспорту',
    academicIntro: 'Окуу жазууларын жүргүзгөн системалардын экспорту менен бааларды жана катышууну CampusOSко жазбастан салыштыруу үчүн колдонуңуз.',
    gradesCsv: 'Баалар, CSV / TSV',
    attendanceCsv: 'Катышуу, CSV / TSV',
    analyzeAcademic: 'Окуу жазууларын талдоо',
    externalGrades: 'тышкы баа',
    externalAttendance: 'тышкы катышуу',
    needsReview: 'текшерүүнү талап кылган жазуу',
    academicFindings: 'Окуу жазуулары боюнча табылгалар',
    noAcademicConflicts: 'Баалар жана катышууда карама-каршылык жок',
    noAcademicConflictsBody: 'CampusOS жана тышкы экспорт салыштырылган талаалар боюнча азыр дал келет.',
    noAcademicSnapshot: 'Окуу жазууларынын экспорту азырынча талдана элек',
    noAcademicSnapshotBody: 'Тышкы окуу жазууларын учурдагы CampusOS маалыматтары менен салыштыруу үчүн баалар жана катышуу экспортун коюңуз.',
    status: { match: 'дал келди', mismatch: 'дал келген жок', only_in_source: 'булакта гана', only_in_campusos: 'CampusOSто гана' }
  }
};


const DEFAULT_SUBJECT_FORM = {
  sourceName: 'My Alatoo Export',
  coursesCsvText: '',
  enrollmentsCsvText: ''
};

const DEFAULT_ACADEMIC_FORM = {
  sourceName: 'OCS Export',
  gradesCsvText: '',
  attendanceCsvText: ''
};

const countFindingsByStatus = (findings = [], statuses = []) => (
  findings.filter((finding) => statuses.includes(finding.status)).length
);

function SummaryBucketGrid({ summary, copy }) {
  const buckets = Object.values(summary || {});
  if (buckets.length === 0) {
    return null;
  }

  return (
    <div className="integration-bucket-grid">
      {buckets.map((bucket) => (
        <div key={bucket.label} className="integration-bucket-card">
          <strong>{bucket.label}</strong>
          <div className="integration-bucket-stats">
            <span>{copy.bucket.source}: {bucket.rowsInExport ?? bucket.rowsInSource ?? 0}</span>
            <span>{copy.bucket.campus}: {bucket.rowsInCampusOS ?? 0}</span>
            <span>{copy.bucket.matched}: {bucket.matched ?? 0}</span>
            <span>{copy.bucket.mismatched}: {bucket.mismatched ?? 0}</span>
            <span>{copy.bucket.onlySource}: {bucket.onlyInExport ?? bucket.onlyInSource ?? 0}</span>
            <span>{copy.bucket.onlyCampus}: {bucket.onlyInCampusOS ?? 0}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

function FindingsList({ title, findings, emptyTitle, emptyDescription, copy }) {
  if (!Array.isArray(findings) || findings.length === 0) {
    return (
      <EmptyState
        compact
        eyebrow={copy.integration}
        title={emptyTitle}
        description={emptyDescription}
        className="integration-empty-state"
      />
    );
  }

  return (
    <section className="integration-findings-card">
      <div className="integration-section-head">
        <h4>{title}</h4>
        <span>{copy.findings(findings.length)}</span>
      </div>

      <div className="integration-findings-list">
        {findings.slice(0, 10).map((finding, index) => (
          <div key={`${finding.entity}-${finding.key}-${index}`} className={`integration-finding-row status-${finding.status}`}>
            <div>
              <strong>{finding.entity}</strong>
              <span>{finding.key}</span>
            </div>
            <div className="integration-finding-meta">
              <span>{copy.status[finding.status] || finding.status.replace(/_/g, ' ')}</span>
              {Array.isArray(finding.differences) && finding.differences.length > 0 ? (
                <span>{finding.differences.map((difference) => difference.field).join(', ')}</span>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export default function IntegrationCenter({ language = 'English' }) {
  const copy = COPY[language] || COPY.English;
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [campusOverview, setCampusOverview] = useState(null);
  const [templates, setTemplates] = useState({
    subjectSelection: { courses: '', enrollments: '' },
    academicRecords: { grades: '', attendance: '' }
  });
  const [statusBanner, setStatusBanner] = useState({ tone: '', title: '', message: '' });
  const [subjectForm, setSubjectForm] = useState(DEFAULT_SUBJECT_FORM);
  const [academicForm, setAcademicForm] = useState(DEFAULT_ACADEMIC_FORM);
  const [subjectLoading, setSubjectLoading] = useState(false);
  const [subjectApplying, setSubjectApplying] = useState(false);
  const [academicLoading, setAcademicLoading] = useState(false);
  const [subjectAnalysis, setSubjectAnalysis] = useState(null);
  const [academicAnalysis, setAcademicAnalysis] = useState(null);

  useEffect(() => {
    const loadOverview = async () => {
      try {
        const response = await api.getIntegrationOverview();
        setCampusOverview(response?.campusOverview || null);
        setTemplates(response?.templates || {
          subjectSelection: { courses: '', enrollments: '' },
          academicRecords: { grades: '', attendance: '' }
        });
      } catch (error) {
        setStatusBanner({
          tone: 'error',
          title: copy.overviewError,
          message: error.message || copy.overviewErrorMessage
        });
      } finally {
        setLoadingOverview(false);
      }
    };

    loadOverview();
  // Load once; the language only changes labels.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refreshOverview = async () => {
    const response = await api.getIntegrationOverview();
    setCampusOverview(response?.campusOverview || null);
    setTemplates(response?.templates || templates);
  };

  const handleAnalyzeSubjectSelection = async () => {
    setSubjectLoading(true);
    try {
      const result = await api.analyzeSubjectSelectionIntegration(subjectForm);
      setSubjectAnalysis(result);
      setStatusBanner({
        tone: 'success',
        title: copy.subjectAnalyzed,
        message: copy.subjectAnalyzedMessage(result?.overview?.externalSelections || 0, result?.overview?.totalFindings || 0)
      });
    } catch (error) {
      setStatusBanner({
        tone: 'error',
        title: copy.subjectFailed,
        message: error.message || copy.subjectFailedMessage
      });
    } finally {
      setSubjectLoading(false);
    }
  };

  const handleApplySubjectSelectionOverride = async () => {
    const confirmed = await confirmAction({ message: copy.overrideConfirm, confirmLabel: copy.overrideConfirmLabel, danger: true });
    if (!confirmed) return;
    setSubjectApplying(true);
    try {
      const result = await api.applySubjectSelectionOverride(subjectForm);
      const changedCourses = Number(result?.summary?.courses?.create || 0) + Number(result?.summary?.courses?.update || 0);
      const changedSelections = Number(result?.summary?.enrollments?.create || 0) + Number(result?.summary?.enrollments?.update || 0);
      setStatusBanner({
        tone: 'success',
        title: copy.overrideDone,
        message: copy.overrideDoneMessage(changedCourses, changedSelections)
      });
      setSubjectAnalysis(null);
      await refreshOverview();
    } catch (error) {
      setStatusBanner({
        tone: 'error',
        title: copy.overrideFailed,
        message: error.message || copy.overrideFailedMessage
      });
    } finally {
      setSubjectApplying(false);
    }
  };

  const handleAnalyzeAcademicRecords = async () => {
    setAcademicLoading(true);
    try {
      const result = await api.analyzeAcademicRecordsIntegration(academicForm);
      setAcademicAnalysis(result);
      setStatusBanner({
        tone: 'success',
        title: copy.academicAnalyzed,
        message: copy.academicAnalyzedMessage(result?.overview?.externalGrades || 0, result?.overview?.externalAttendance || 0)
      });
    } catch (error) {
      setStatusBanner({
        tone: 'error',
        title: copy.academicFailed,
        message: error.message || copy.academicFailedMessage
      });
    } finally {
      setAcademicLoading(false);
    }
  };

  const unifiedConflictCount = (subjectAnalysis?.overview?.totalFindings || 0) + (academicAnalysis?.overview?.totalFindings || 0);

  return (
    <div className="page integration-page">
      <div className="page-header integration-header">
        <div>
          <span className="integration-eyebrow">{copy.eyebrow}</span>
          <h1>{copy.title}</h1>
          <p>{copy.intro}</p>
        </div>
      </div>

      <StatusBanner tone={statusBanner.tone || 'info'} title={statusBanner.title} message={statusBanner.message} />

      {loadingOverview ? null : (
        <div className="integration-overview-grid">
          <div className="integration-overview-card">
            <span>{copy.students}</span>
            <strong>{campusOverview?.students || 0}</strong>
          </div>
          <div className="integration-overview-card">
            <span>{copy.courses}</span>
            <strong>{campusOverview?.courses || 0}</strong>
          </div>
          <div className="integration-overview-card">
            <span>{copy.enrollments}</span>
            <strong>{campusOverview?.enrollments || 0}</strong>
          </div>
          <div className="integration-overview-card">
            <span>{copy.grades}</span>
            <strong>{campusOverview?.grades || 0}</strong>
          </div>
          <div className="integration-overview-card">
            <span>{copy.attendance}</span>
            <strong>{campusOverview?.attendanceRecords || 0}</strong>
          </div>
          <div className="integration-overview-card highlight">
            <span>{copy.openFindings}</span>
            <strong>{unifiedConflictCount}</strong>
          </div>
        </div>
      )}

      <div className="integration-panels">
        <section className="integration-panel">
          <div className="integration-section-head">
            <div>
              <h3>{copy.subjectTitle}</h3>
              <p>{copy.subjectIntro}</p>
            </div>
          </div>

          <div className="integration-form-grid">
            <label className="integration-field">
              <span>{copy.sourceLabel}</span>
              <input
                value={subjectForm.sourceName}
                onChange={(event) => setSubjectForm((current) => ({ ...current, sourceName: event.target.value }))}
                placeholder="My Alatoo Export"
              />
            </label>

            <label className="integration-field integration-field-wide">
              <span>{copy.coursesCsv}</span>
              <textarea
                value={subjectForm.coursesCsvText}
                onChange={(event) => setSubjectForm((current) => ({ ...current, coursesCsvText: event.target.value }))}
                placeholder={templates.subjectSelection?.courses || ''}
              />
            </label>

            <label className="integration-field integration-field-wide">
              <span>{copy.enrollmentsCsv}</span>
              <textarea
                value={subjectForm.enrollmentsCsvText}
                onChange={(event) => setSubjectForm((current) => ({ ...current, enrollmentsCsvText: event.target.value }))}
                placeholder={templates.subjectSelection?.enrollments || ''}
              />
            </label>
          </div>

          <div className="integration-action-row">
            <button type="button" className="btn-secondary" onClick={() => setSubjectForm({
              sourceName: 'My Alatoo Export',
              coursesCsvText: templates.subjectSelection?.courses || '',
              enrollmentsCsvText: templates.subjectSelection?.enrollments || ''
            })}>
              {copy.loadExample}
            </button>
            <button type="button" className="btn-secondary" onClick={handleAnalyzeSubjectSelection} disabled={subjectLoading}>
              {subjectLoading ? copy.analyzing : copy.analyzeSnapshot}
            </button>
            <button type="button" className="btn-primary" onClick={handleApplySubjectSelectionOverride} disabled={subjectApplying}>
              {subjectApplying ? copy.applying : copy.applyOverride}
            </button>
          </div>

          {subjectAnalysis ? (
            <>
              <div className="integration-mini-stats">
                <div>
                  <strong>{subjectAnalysis.overview.externalCourses}</strong>
                  <span>{copy.externalCourses}</span>
                </div>
                <div>
                  <strong>{subjectAnalysis.overview.externalSelections}</strong>
                  <span>{copy.externalSelections}</span>
                </div>
                <div>
                  <strong>{subjectAnalysis.overview.pendingCourseConflicts + subjectAnalysis.overview.pendingSelectionConflicts}</strong>
                  <span>{copy.pendingConflicts}</span>
                </div>
              </div>

              <SummaryBucketGrid summary={subjectAnalysis.summary} copy={copy} />
              <FindingsList
                title={copy.subjectFindings}
                findings={subjectAnalysis.findings}
                emptyTitle={copy.noSubjectConflicts}
                emptyDescription={copy.noSubjectConflictsBody}
                copy={copy}
              />
            </>
          ) : (
            <EmptyState
              compact
              eyebrow={copy.readOnly}
              title={copy.noSubjectSnapshot}
              description={copy.noSubjectSnapshotBody}
              className="integration-empty-state"
            />
          )}
        </section>

        <section className="integration-panel">
          <div className="integration-section-head">
            <div>
              <h3>{copy.academicTitle}</h3>
              <p>{copy.academicIntro}</p>
            </div>
          </div>

          <div className="integration-form-grid">
            <label className="integration-field">
              <span>{copy.sourceLabel}</span>
              <input
                value={academicForm.sourceName}
                onChange={(event) => setAcademicForm((current) => ({ ...current, sourceName: event.target.value }))}
                placeholder="OCS Export"
              />
            </label>

            <label className="integration-field integration-field-wide">
              <span>{copy.gradesCsv}</span>
              <textarea
                value={academicForm.gradesCsvText}
                onChange={(event) => setAcademicForm((current) => ({ ...current, gradesCsvText: event.target.value }))}
                placeholder={templates.academicRecords?.grades || ''}
              />
            </label>

            <label className="integration-field integration-field-wide">
              <span>{copy.attendanceCsv}</span>
              <textarea
                value={academicForm.attendanceCsvText}
                onChange={(event) => setAcademicForm((current) => ({ ...current, attendanceCsvText: event.target.value }))}
                placeholder={templates.academicRecords?.attendance || ''}
              />
            </label>
          </div>

          <div className="integration-action-row">
            <button type="button" className="btn-secondary" onClick={() => setAcademicForm({
              sourceName: 'OCS Export',
              gradesCsvText: templates.academicRecords?.grades || '',
              attendanceCsvText: templates.academicRecords?.attendance || ''
            })}>
              {copy.loadExample}
            </button>
            <button type="button" className="btn-primary" onClick={handleAnalyzeAcademicRecords} disabled={academicLoading}>
              {academicLoading ? copy.analyzing : copy.analyzeAcademic}
            </button>
          </div>

          {academicAnalysis ? (
            <>
              <div className="integration-mini-stats">
                <div>
                  <strong>{academicAnalysis.overview.externalGrades}</strong>
                  <span>{copy.externalGrades}</span>
                </div>
                <div>
                  <strong>{academicAnalysis.overview.externalAttendance}</strong>
                  <span>{copy.externalAttendance}</span>
                </div>
                <div>
                  <strong>{countFindingsByStatus(academicAnalysis.findings, ['mismatch', 'only_in_source'])}</strong>
                  <span>{copy.needsReview}</span>
                </div>
              </div>

              <SummaryBucketGrid summary={academicAnalysis.summary} copy={copy} />
              <FindingsList
                title={copy.academicFindings}
                findings={academicAnalysis.findings}
                emptyTitle={copy.noAcademicConflicts}
                emptyDescription={copy.noAcademicConflictsBody}
                copy={copy}
              />
            </>
          ) : (
            <EmptyState
              compact
              eyebrow={copy.readOnly}
              title={copy.noAcademicSnapshot}
              description={copy.noAcademicSnapshotBody}
              className="integration-empty-state"
            />
          )}
        </section>
      </div>
    </div>
  );
}
