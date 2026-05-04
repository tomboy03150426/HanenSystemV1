import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";

const treatments = {
  "magnetic-chair": {
    label: "磁波椅",
    fields: ["私密處", "泌尿道"],
    tone: "rose"
  },
  "vaginal-laser": {
    label: "陰道雷射",
    fields: ["乾澀", "敏感度", "緊實度"],
    tone: "green"
  }
};

const seedRecords = generateDemoRecords(50);

const statusLabels = {
  queued: "待患者填寫",
  active: "填寫中",
  pending_signature: "待補簽名",
  completed: "已完成"
};

function App() {
  const params = new URLSearchParams(window.location.search);
  const initialView = ["reception", "patient", "staff", "history"].includes(params.get("view")) ? params.get("view") : "reception";
  const [view, setView] = useState(initialView);
  const [records, setRecords] = useState(() => {
    const saved = localStorage.getItem("hanen.react.records.v1");
    const parsed = saved ? JSON.parse(saved) : [];
    const source = parsed.length >= 50 ? parsed : seedRecords;
    return dedupeCourseRecords(source.map(normalizeRecord));
  });
  const [selectedId, setSelectedId] = useState(params.get("record") || seedRecords[0].id);
  const [staffLoggedIn, setStaffLoggedIn] = useState(false);
  const selectedRecord = records.find((record) => record.id === selectedId) || records[0];

  function persist(nextRecords) {
    const normalizedRecords = dedupeCourseRecords(nextRecords.map(normalizeRecord));
    setRecords(normalizedRecords);
    localStorage.setItem("hanen.react.records.v1", JSON.stringify(normalizedRecords));
  }

  function navigate(nextView, recordId = selectedId) {
    setView(nextView);
    setSelectedId(recordId);
    const nextParams = new URLSearchParams();
    nextParams.set("view", nextView);
    if (nextView === "patient" && recordId) nextParams.set("record", recordId);
    window.history.replaceState({}, "", `${window.location.pathname}?${nextParams.toString()}`);
  }

  function updateRecord(id, patch) {
    persist(records.map((record) => (record.id === id ? { ...record, ...patch, updatedAt: formatNow() } : record)));
  }

  return (
    <div className="app-shell">
      <Header view={view} onNavigate={navigate} />
      <main className="page-stage" key={view}>
        {view === "reception" && (
          <ReceptionView records={records} selectedRecord={selectedRecord} onCreate={(record) => {
            persist([record, ...records]);
            navigate("patient", record.id);
          }} onSelect={setSelectedId} onOpenPatient={(id) => navigate("patient", id)} onUpdate={updateRecord} />
        )}
        {view === "patient" && selectedRecord && (
          <PatientView record={selectedRecord} onBack={() => navigate("reception", selectedRecord.id)} onUpdate={updateRecord} />
        )}
        {view === "staff" && (
          <StaffView
            records={records}
            selectedRecord={selectedRecord}
            selectedId={selectedId}
            staffLoggedIn={staffLoggedIn}
            onLogin={() => setStaffLoggedIn(true)}
            onLogout={() => setStaffLoggedIn(false)}
            onSelect={setSelectedId}
            onUpdate={updateRecord}
          />
        )}
        {view === "history" && <HistoryView records={records} />}
      </main>
    </div>
  );
}

function Header({ view, onNavigate }) {
  return (
    <header className="app-header">
      <div className="brand-lockup">
        <span className="brand-dot" aria-hidden="true" />
        <div>
          <p>Han En Clinic</p>
          <h1>自費療程紀錄系統</h1>
        </div>
      </div>
      <nav className="segmented-nav" aria-label="系統模式">
        {[
          ["reception", "櫃台"],
          ["patient", "患者"],
          ["staff", "醫護 / 後台"],
          ["history", "歷史"]
        ].map(([key, label]) => (
          <button key={key} className={view === key ? "active" : ""} onClick={() => onNavigate(key)}>
            {label}
          </button>
        ))}
      </nav>
    </header>
  );
}

function ReceptionView({ records, selectedRecord, onCreate, onSelect, onOpenPatient, onUpdate }) {
  const [queueSearch, setQueueSearch] = useState("");
  const [queueStatus, setQueueStatus] = useState("all");
  const [receptionNotice, setReceptionNotice] = useState("");
  const [form, setForm] = useState({
    name: "王小姐",
    birthday: "1990-06-12",
    idNo: "C123456789",
    chartNo: "C318002",
    treatmentType: "magnetic-chair",
    paymentPlan: "paid_full",
    sessions: 8,
    doctor: "許醫師",
    nurse: "陳護理師"
  });

  function submit(event) {
    event.preventDefault();
    const existingRecord = findExistingCourse(records, form);
    if (existingRecord) {
      const canStartNextVisit = hasPatientProgress(existingRecord) && (existingRecord.visitIndex || 1) < existingRecord.sessions;
      if (canStartNextVisit) {
        const nextVisitIndex = (existingRecord.visitIndex || 1) + 1;
        onUpdate(existingRecord.id, {
          status: "queued",
          staffTodo: false,
          visitIndex: nextVisitIndex,
          treatmentDate: new Date().toISOString().slice(0, 10),
          mode: "M1",
          intensity: "60%",
          scores: treatments[existingRecord.treatmentType].fields.map(() => null),
          signature: ""
        });
        setReceptionNotice(`${existingRecord.name} 的 ${treatments[existingRecord.treatmentType].label} 療程已存在，已開啟第 ${nextVisitIndex} 堂重新填寫。`);
      } else {
        setReceptionNotice(`${existingRecord.name} 的 ${treatments[existingRecord.treatmentType].label} 療程已建立過，已切換到既有表單。`);
      }
      onSelect(existingRecord.id);
      onOpenPatient(existingRecord.id);
      return;
    }

    const sessions = Number(form.sessions) || 1;
    setReceptionNotice("");
    onCreate({
      ...form,
      id: `HE-${new Date().toISOString().slice(0, 10).replaceAll("-", "")}-${form.chartNo}`,
      sessions,
      visitIndex: 1,
      status: "queued",
      createdAt: new Date().toISOString().slice(0, 10),
      updatedAt: formatNow(),
      treatmentDate: new Date().toISOString().slice(0, 10),
      mode: "M1",
      intensity: "60%",
      scores: treatments[form.treatmentType].fields.map(() => null),
      signature: "",
      staffTodo: false,
      revenue: form.paymentPlan === "paid_full" ? Number(form.sessions) * 2500 : 2500
    });
  }

  const filteredQueue = useMemo(() => {
    const keyword = queueSearch.trim().toLowerCase();
    return records.filter((record) => {
      const hitStatus = queueStatus === "all" || record.status === queueStatus;
      const hitKeyword =
        !keyword ||
        [record.name, record.chartNo, record.id, treatments[record.treatmentType].label]
          .join(" ")
          .toLowerCase()
          .includes(keyword);
      return hitStatus && hitKeyword;
    });
  }, [records, queueSearch, queueStatus]);

  const queueSummary = useMemo(() => ({
    total: records.length,
    waiting: records.filter((record) => record.status === "queued").length,
    active: records.filter((record) => record.status === "active").length
  }), [records]);
  return (
    <section className="workspace two-column reception-workspace">
      <Panel eyebrow="Reception launcher" title="建立當次療程">
        <p className="helper">櫃台只需要完成開單資訊，下一步直接把平板交給患者填寫。</p>
        <form className="form-stack" onSubmit={submit}>
          <div className="field-grid">
            <TextField label="姓名" value={form.name} onChange={(name) => setForm({ ...form, name })} />
            <TextField label="生日" type="date" value={form.birthday} onChange={(birthday) => setForm({ ...form, birthday })} />
            <TextField label="身分證字號" value={form.idNo} onChange={(idNo) => setForm({ ...form, idNo })} />
            <TextField label="病歷號" value={form.chartNo} onChange={(chartNo) => setForm({ ...form, chartNo })} />
            <SelectField label="療程" value={form.treatmentType} onChange={(treatmentType) => setForm({ ...form, treatmentType })} options={[
              ["magnetic-chair", "磁波椅"],
              ["vaginal-laser", "陰道雷射"]
            ]} />
            <SelectField label="付款" value={form.paymentPlan} onChange={(paymentPlan) => setForm({ ...form, paymentPlan })} options={[
              ["paid_full", "已付清方案"],
              ["per_visit", "單次付款"]
            ]} />
            <TextField label="堂數" type="number" value={form.sessions} onChange={(sessions) => setForm({ ...form, sessions })} />
            <TextField label="護理師" value={form.nurse} onChange={(nurse) => setForm({ ...form, nurse })} />
          </div>
          {receptionNotice && <div className="form-notice warning">{receptionNotice}</div>}
          <button className="primary-action">建立並開啟患者表單</button>
        </form>
      </Panel>

      <Panel eyebrow="Today queue" title="今日填表佇列" action={<StatusPill>{records.length} 筆</StatusPill>}>
        <div className="queue-ops">
          <div className="queue-summary">
            <InfoTile label="今日總量" value={queueSummary.total} />
            <InfoTile label="待填寫" value={queueSummary.waiting} />
            <InfoTile label="填寫中" value={queueSummary.active} />
          </div>
          <div className="queue-controls">
            <label className="search-control">
              <span>搜尋</span>
              <input value={queueSearch} onChange={(event) => setQueueSearch(event.target.value)} placeholder="姓名、病歷號、療程" />
            </label>
            <SelectField label="狀態" value={queueStatus} onChange={setQueueStatus} options={[
              ["all", "全部狀態"],
              ["queued", "待患者填寫"],
              ["active", "填寫中"],
              ["pending_signature", "待補簽名"],
              ["completed", "已完成"]
            ]} />
          </div>
        </div>
        <div className="master-detail">
          <RecordList records={filteredQueue} selectedId={selectedRecord?.id} onSelect={onSelect} isFiveRows />
          <RecordSummary record={selectedRecord} onOpenPatient={onOpenPatient} />
        </div>
        {filteredQueue.length > 5 && <p className="queue-note">另有 {filteredQueue.length - 5} 筆符合條件，請用搜尋或狀態篩選快速定位。</p>}
      </Panel>
    </section>
  );
}

function PatientView({ record, onBack, onUpdate }) {
  const treatment = treatments[record.treatmentType];
  const [scores, setScores] = useState(record.scores);
  const [signature, setSignature] = useState(record.signature || "");
  const [signatureOpen, setSignatureOpen] = useState(false);
  const [successOpen, setSuccessOpen] = useState(false);
  const [submittedVisitIndex, setSubmittedVisitIndex] = useState(null);
  const [validation, setValidation] = useState({});
  const [notice, setNotice] = useState("");
  const visitIndex = Math.min(record.visitIndex || 1, record.sessions || 1);

  useEffect(() => {
    setScores(record.scores);
    setSignature(record.signature || "");
    setSignatureOpen(false);
    setSuccessOpen(false);
    setSubmittedVisitIndex(null);
    setValidation({});
    setNotice("");
  }, [record.id, record.visitIndex]);

  function submit() {
    const hasScores = scores.every(Boolean);
    const missingScores = treatment.fields.reduce((list, field, index) => {
      if (!scores[index]) list.push(index);
      return list;
    }, []);
    if (missingScores.length || !signature) {
      setValidation({
        scores: missingScores,
        signature: !signature
      });
      setNotice("請先完成所有困擾評分與患者簽名。");
      return;
    }
    onUpdate(record.id, {
      scores,
      signature,
      status: hasScores && signature ? "active" : hasScores ? "pending_signature" : "active",
      staffTodo: Boolean(hasScores && signature)
    });
    setValidation({});
    setNotice("已送出成功，醫護後台可以查看這份表單。");
    setSubmittedVisitIndex(visitIndex);
    setSuccessOpen(true);
  }

  return (
    <section className="workspace patient-workspace">
      <Panel eyebrow="Patient tablet" title={`${treatment.label} 患者填寫`} action={<button className="ghost-action" onClick={onBack}>回櫃台</button>}>
        <div className="patient-hero">
          <InfoTile label="姓名" value={record.name} />
          <InfoTile label="病歷號" value={record.chartNo} />
          <InfoTile label="療程" value={`${treatment.label} / ${record.sessions} 堂`} />
          <InfoTile label="付款" value={record.paymentPlan === "paid_full" ? "已付清方案" : "單次付款"} />
        </div>

        <div className={`session-card ${notice && Object.keys(validation).length ? "is-error" : ""}`}>
          <div className="section-heading">
            <div>
              <h3>本次填寫第 {visitIndex} 堂</h3>
              <p>1 代表低困擾，10 代表高困擾。</p>
            </div>
            <StatusPill>{statusLabels[record.status]}</StatusPill>
          </div>
          <div className="patient-task-grid">
            <div className="scale-grid">
              {treatment.fields.map((label, index) => (
                <ScaleField
                  key={label}
                  label={label}
                  value={scores[index]}
                  hasError={validation.scores?.includes(index)}
                  onChange={(value) => setScores(scores.map((score, scoreIndex) => (scoreIndex === index ? value : score)))}
                />
              ))}
            </div>
            <div className={`signature-box ${validation.signature ? "is-error" : ""}`}>
              <div>
                <span>患者簽名</span>
                <strong>{signature ? "已完成簽名" : "尚未簽名"}</strong>
              </div>
              {signature ? <img className="signature-preview" src={signature} alt="患者簽名預覽" /> : <p className="signature-empty">請完成手寫簽名。</p>}
              <button className="secondary-action" onClick={() => setSignatureOpen(true)}>{signature ? "重新簽名" : "開啟簽名板"}</button>
            </div>
          </div>
          <div className="actions-row">
            <button className="ghost-action" onClick={submit}>儲存草稿</button>
            <button className="primary-action" onClick={submit}>送出給醫護後台</button>
          </div>
          {notice && <div className={`form-notice ${Object.keys(validation).length ? "error" : "success"}`}>{notice}</div>}
        </div>
      </Panel>
      {successOpen && (
        <SuccessDialog
          title="送出成功"
          message={`第 ${submittedVisitIndex || visitIndex} 堂患者填寫已送出，醫護後台可以接續補寫醫療參數。`}
          onClose={() => setSuccessOpen(false)}
        />
      )}
      {signatureOpen && (
        <SignatureModal
          initialSignature=""
          onClose={() => setSignatureOpen(false)}
          onSave={(nextSignature) => {
            setSignature(nextSignature);
            setSignatureOpen(false);
            onUpdate(record.id, { signature: nextSignature });
          }}
        />
      )}
    </section>
  );
}

function StaffView({ records, selectedRecord, selectedId, staffLoggedIn, onLogin, onLogout, onSelect, onUpdate }) {
  const [filter, setFilter] = useState("all");
  const [staffSearch, setStaffSearch] = useState("");
  const filtered = useMemo(() => {
    const keyword = staffSearch.trim().toLowerCase();
    return records.filter((record) => {
      const hitStatus = filter === "all" || record.status === filter;
      const hitKeyword =
        !keyword ||
        [
          record.name,
          record.chartNo,
          record.id,
          treatments[record.treatmentType].label,
          record.doctor,
          record.nurse
        ]
          .join(" ")
          .toLowerCase()
          .includes(keyword);
      return hitStatus && hitKeyword;
    });
  }, [records, filter, staffSearch]);
  const stats = useMemo(() => ({
    today: records.length,
    todo: records.filter((record) => record.staffTodo).length,
    revenue: records.reduce((sum, record) => sum + record.revenue, 0),
    completion: records.length ? Math.round((records.filter((record) => record.status === "completed").length / records.length) * 100) : 0
  }), [records]);
  const reminders = useMemo(() => [
    { label: "待補醫療參數", value: records.filter((record) => record.staffTodo).length },
    { label: "待患者簽名", value: records.filter((record) => !record.signature).length },
    { label: "今日需優先 check", value: records.filter((record) => record.status === "pending_signature" || record.staffTodo).length }
  ], [records]);

  return (
    <section className="workspace staff-workspace">
      <aside className="sidebar-card">
        <p className="eyebrow-text">Clinical access</p>
        <h2>{staffLoggedIn ? "陳護理師" : "醫護登入"}</h2>
        <p className="helper">{staffLoggedIn ? "待辦清單會優先顯示需要補寫醫療參數的個案。" : "示範帳號可直接進入後台工作區。"}</p>
        {staffLoggedIn && (
          <div className="priority-list">
            <strong>優先提醒</strong>
            {reminders.map((item) => (
              <div className="priority-item" key={item.label}>
                <span>{item.label}</span>
                <b>{item.value}</b>
              </div>
            ))}
          </div>
        )}
        {staffLoggedIn ? (
          <button className="ghost-action" onClick={onLogout}>登出</button>
        ) : (
          <button className="primary-action" onClick={onLogin}>載入示範帳號</button>
        )}
      </aside>

      <Panel eyebrow="Clinic dashboard" title="醫護與老闆追蹤後台">
        <div className="kpi-grid">
          <InfoTile label="今日表單" value={stats.today} />
          <InfoTile label="待補資料" value={stats.todo} />
          <InfoTile label="單次收款" value={`NT$${stats.revenue.toLocaleString("zh-TW")}`} />
          <InfoTile label="完成率" value={`${stats.completion}%`} />
        </div>

        <div className="toolbar-row">
          <div className="filter-tabs">
            {[
              ["queued", "待填"],
              ["active", "填寫中"],
              ["pending_signature", "待簽名"],
              ["completed", "完成"],
              ["all", "全部"]
            ].map(([key, label]) => (
              <button key={key} className={filter === key ? "active" : ""} onClick={() => setFilter(key)}>{label}</button>
            ))}
          </div>
        </div>

        <label className="search-control staff-search">
          <span>搜尋個案</span>
          <input value={staffSearch} onChange={(event) => setStaffSearch(event.target.value)} placeholder="姓名、病歷號、療程、醫師、護理師" />
        </label>

        {staffLoggedIn ? (
          <div className="master-detail staff-detail">
            <RecordList records={filtered} selectedId={selectedId} onSelect={onSelect} isScrollable />
            <ClinicalEditor record={selectedRecord} onUpdate={onUpdate} />
          </div>
        ) : (
          <div className="empty-state">
            <h3>登入後顯示病患清單與醫護工作區</h3>
            <p>後台資訊會依照待處理狀態排序，讓護理師 check、醫師追蹤、老闆看數據都更快。</p>
          </div>
        )}
      </Panel>
    </section>
  );
}

function ClinicalEditor({ record, onUpdate }) {
  if (!record) return null;
  const treatment = treatments[record.treatmentType];
  const [validation, setValidation] = useState({});
  const [notice, setNotice] = useState("");

  useEffect(() => {
    setValidation({});
    setNotice("");
  }, [record.id]);

  function updateClinicalField(field, value) {
    setValidation((current) => ({ ...current, [field]: false }));
    onUpdate(record.id, { [field]: value });
  }

  function completeRecord() {
    const missing = {
      treatmentDate: !record.treatmentDate,
      mode: !record.mode,
      intensity: !String(record.intensity || "").trim(),
      nurse: !String(record.nurse || "").trim(),
      scores: record.scores.some((score) => !score),
      signature: !record.signature
    };
    if (Object.values(missing).some(Boolean)) {
      setValidation(missing);
      setNotice(`請先完成${formatMissingClinicalFields(missing)}。`);
      return;
    }
    setValidation({});
    setNotice("");
    onUpdate(record.id, { status: "completed", staffTodo: false });
  }

  return (
    <div className={`detail-card ${Object.values(validation).some(Boolean) ? "is-error" : ""}`}>
      <div className="section-heading">
        <div>
          <h3>{record.name} / {treatment.label}</h3>
          <p>{record.chartNo} · {record.doctor || "未指定醫師"} · {record.nurse || "未指定護理師"}</p>
        </div>
        <StatusPill>{statusLabels[record.status]}</StatusPill>
      </div>
      <div className="clinical-grid">
        <TextField label="日期" type="date" value={record.treatmentDate} hasError={validation.treatmentDate} onChange={(treatmentDate) => updateClinicalField("treatmentDate", treatmentDate)} />
        <SelectField label="模式" value={record.mode} hasError={validation.mode} onChange={(mode) => updateClinicalField("mode", mode)} options={[["M1", "M1"], ["M2", "M2"], ["M3", "M3"], ["M4", "M4"]]} />
        <SelectField label="強度" value={record.intensity} hasError={validation.intensity} onChange={(intensity) => updateClinicalField("intensity", intensity)} options={[["20%", "20%"], ["40%", "40%"], ["60%", "60%"], ["80%", "80%"]]} />
        <TextField label="護理師" value={record.nurse} hasError={validation.nurse} onChange={(nurse) => updateClinicalField("nurse", nurse)} />
      </div>
      <div className="history-strip">
        {treatment.fields.map((field, index) => (
          <div className={validation.scores ? "validation-wrap is-error" : ""} key={field}>
            <InfoTile label={field} value={record.scores[index] ? `${record.scores[index]} / 10` : "-"} />
          </div>
        ))}
        <div className={validation.signature ? "validation-wrap is-error" : ""}>
          <InfoTile label="患者簽名" value={record.signature ? "已簽名" : "尚未簽名"} />
        </div>
      </div>
      {record.signature ? <img className="clinical-signature" src={record.signature} alt={`${record.name} 簽名`} /> : null}
      {notice && <div className="form-notice error">{notice}</div>}
      <div className="actions-row">
        <button className="ghost-action" onClick={() => exportRecordPdf(record)}>匯出 PDF</button>
        <button className="primary-action" onClick={completeRecord}>標記完成</button>
      </div>
    </div>
  );
}

function HistoryView({ records }) {
  const [treatmentFilter, setTreatmentFilter] = useState("all");
  const [metric, setMetric] = useState("count");
  const scopedRecords = useMemo(
    () => records.filter((record) => treatmentFilter === "all" || record.treatmentType === treatmentFilter),
    [records, treatmentFilter]
  );
  const stats = useMemo(() => buildHistoryStats(scopedRecords), [scopedRecords]);

  return (
    <section className="workspace history-workspace" key={`${treatmentFilter}-${metric}`}>
      <Panel
        eyebrow="Owner analytics"
        title="歷史紀錄與增長"
        action={<StatusPill>{scopedRecords.length} 筆紀錄</StatusPill>}
      >
        <div className="history-toolbar">
          <div className="filter-tabs">
            {[
              ["all", "全部項目"],
              ["magnetic-chair", "磁波椅"],
              ["vaginal-laser", "陰道雷射"]
            ].map(([key, label]) => (
              <button key={key} className={treatmentFilter === key ? "active" : ""} onClick={() => setTreatmentFilter(key)}>{label}</button>
            ))}
          </div>
          <div className="filter-tabs">
            {[
              ["count", "療程量"],
              ["revenue", "營收"],
              ["avgScore", "平均困擾"]
            ].map(([key, label]) => (
              <button key={key} className={metric === key ? "active" : ""} onClick={() => setMetric(key)}>{label}</button>
            ))}
          </div>
        </div>

        <div className="kpi-grid history-kpis">
          <InfoTile label="總療程量" value={stats.totalCount} />
          <InfoTile label="總營收" value={`NT$${stats.totalRevenue.toLocaleString("zh-TW")}`} />
          <InfoTile label="完成率" value={`${stats.completion}%`} />
          <InfoTile label="平均困擾" value={`${stats.avgScore.toFixed(1)} / 10`} />
        </div>

        <GrowthPanel records={scopedRecords} metric={metric} isHero />

        <div className="history-grid">
          <FeelingTrend records={records} />
          <TreatmentMix records={scopedRecords} />
        </div>
      </Panel>
    </section>
  );
}

function GrowthPanel({ records, metric = "count", isHero = false }) {
  const growth = useMemo(() => buildGrowthSeries(records), [records]);
  const metricLabels = {
    count: "療程量",
    revenue: "營收",
    avgScore: "平均困擾"
  };
  const totalRevenue = growth.reduce((sum, item) => sum + item.revenue, 0);
  const latest = growth.at(-1);
  const previous = growth.at(-2);
  const latestValue = latest?.[metric] || 0;
  const previousValue = previous?.[metric] || 0;
  const growthRate = previousValue ? Math.round(((latestValue - previousValue) / previousValue) * 100) : latestValue ? 100 : 0;
  const maxValue = Math.max(1, ...growth.map((item) => item[metric] || 0));

  return (
    <section className="growth-panel" aria-label="老闆歷史增長">
      <div className="section-heading">
        <div>
          <h3>{metricLabels[metric]}歷史增長</h3>
          <p>{isHero ? "可作為診所宣傳備用圖，聚焦成長曲線與患者感受。" : "切換不同項目時會保留同一套視覺尺度與動態。"}</p>
        </div>
        <StatusPill tone={growthRate >= 0 ? "active" : "pending_signature"}>{growthRate >= 0 ? "+" : ""}{growthRate}% MoM</StatusPill>
      </div>
      <div className="growth-body">
        <LineChart
          data={growth}
          metric={metric}
          maxValue={maxValue}
          variant={isHero ? "hero" : "default"}
          label={`${metricLabels[metric]}近六個月折線圖`}
        />
        <div className="growth-summary">
          <InfoTile label="近六月療程量" value={growth.reduce((sum, item) => sum + item.count, 0)} />
          <InfoTile label="近六月營收" value={`NT$${totalRevenue.toLocaleString("zh-TW")}`} />
        </div>
      </div>
    </section>
  );
}

function FeelingTrend({ records }) {
  const series = useMemo(() => Object.entries(treatments).map(([key, treatment]) => ({
    key,
    label: treatment.label,
    data: buildGrowthSeries(records.filter((record) => record.treatmentType === key))
  })), [records]);
  const maxValue = Math.max(10, ...series.flatMap((item) => item.data.map((point) => point.avgScore || 0)));

  return (
    <section className="mini-visual-card feeling-card">
      <div className="section-heading">
        <div>
          <h3>患者治療感受趨勢</h3>
          <p>依療程分開看平均困擾分數，越低代表患者主觀感受越好。</p>
        </div>
      </div>
      <div className="feeling-grid">
        {series.map((item) => (
          <div className="feeling-panel" key={item.key}>
            <div className="chart-subhead">
              <strong>{item.label}</strong>
              <span>{item.data.at(-1)?.avgScore ? `${item.data.at(-1).avgScore.toFixed(1)} / 10` : "-"}</span>
            </div>
            <LineChart data={item.data} metric="avgScore" maxValue={maxValue} compact label={`${item.label}患者感受折線圖`} />
          </div>
        ))}
      </div>
    </section>
  );
}

function LineChart({ data, metric, maxValue, label, compact = false, variant = "default" }) {
  const width = 640;
  const height = variant === "hero" ? 300 : compact ? 168 : 230;
  const paddingX = compact ? 28 : 42;
  const paddingTop = compact ? 18 : 24;
  const paddingBottom = compact ? 28 : 36;
  const chartHeight = height - paddingTop - paddingBottom;
  const points = data.map((item, index) => {
    const x = paddingX + (index * (width - paddingX * 2)) / Math.max(1, data.length - 1);
    const ratio = (item[metric] || 0) / Math.max(1, maxValue);
    const y = paddingTop + (1 - ratio) * chartHeight;
    return { ...item, x, y };
  });
  const path = buildSmoothPath(points);
  const baseline = height - paddingBottom;
  const areaPath = `${path} L ${points.at(-1)?.x || paddingX} ${baseline} L ${points[0]?.x || paddingX} ${baseline} Z`;
  const gridLines = Array.from({ length: 4 }, (_, index) => paddingTop + (chartHeight * index) / 3);
  const gradientId = `lineGradient-${metric}-${compact ? "compact" : "large"}`;
  const glowId = `lineGlow-${metric}-${compact ? "compact" : "large"}`;
  const latestPoint = points.at(-1);
  const firstPoint = points[0];

  return (
    <div className={`line-chart ${compact ? "compact" : ""} ${variant === "hero" ? "hero-chart" : ""}`} role="img" aria-label={label}>
      {variant === "hero" && (
        <div className="chart-story">
          <span>近六月趨勢</span>
          <strong>{latestPoint ? formatMetric(latestPoint[metric], metric) : "-"}</strong>
          <em>從 {firstPoint?.month || "-"} 到 {latestPoint?.month || "-"}</em>
        </div>
      )}
      <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
        <defs>
          <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="rgba(99, 91, 255, 0.34)" />
            <stop offset="58%" stopColor="rgba(99, 91, 255, 0.09)" />
            <stop offset="100%" stopColor="rgba(99, 91, 255, 0)" />
          </linearGradient>
          <filter id={glowId} x="-20%" y="-40%" width="140%" height="180%">
            <feGaussianBlur stdDeviation="5" result="blur" />
            <feColorMatrix in="blur" type="matrix" values="0 0 0 0 0.388 0 0 0 0 0.357 0 0 0 0 1 0 0 0 .38 0" result="glow" />
            <feMerge>
              <feMergeNode in="glow" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        {gridLines.map((y) => <line className="chart-grid-line" key={y} x1={paddingX} x2={width - paddingX} y1={y} y2={y} />)}
        <line className="chart-axis-line" x1={paddingX} x2={width - paddingX} y1={baseline} y2={baseline} />
        <path className="line-area" d={areaPath} style={{ fill: `url(#${gradientId})` }} />
        <path className="line-glow-path" d={path} style={{ filter: `url(#${glowId})` }} />
        <path className="line-path" d={path} />
        {points.map((point) => (
          <g key={point.month}>
            <circle className="line-dot" cx={point.x} cy={point.y} r={compact ? 4 : 5} />
            {variant !== "hero" && !compact && <text x={point.x} y={height - 12} textAnchor="middle">{point.month.replace("月", "")}</text>}
          </g>
        ))}
        {variant === "hero" && latestPoint && (
          <g className="line-callout">
            <line x1={latestPoint.x} x2={latestPoint.x} y1={latestPoint.y} y2={baseline} />
            <circle cx={latestPoint.x} cy={latestPoint.y} r="8" />
            <text x={Math.min(latestPoint.x + 16, width - 130)} y={Math.max(latestPoint.y - 14, 26)}>{formatMetric(latestPoint[metric], metric)}</text>
          </g>
        )}
      </svg>
      <div className={`line-labels ${variant === "hero" ? "axis-only" : ""}`}>
        {points.map((point) => (
          <span key={point.month}>
            {variant !== "hero" && <strong>{formatMetric(point[metric], metric)}</strong>}
            <em>{point.month.replace("月", "")}</em>
          </span>
        ))}
      </div>
    </div>
  );
}

function TreatmentMix({ records }) {
  const total = Math.max(1, records.length);
  const rows = Object.entries(treatments).map(([key, treatment]) => {
    const count = records.filter((record) => record.treatmentType === key).length;
    return { key, label: treatment.label, count, percent: Math.round((count / total) * 100) };
  });

  return (
    <section className="mini-visual-card">
      <div className="section-heading">
        <div>
          <h3>項目占比</h3>
          <p>不同自費項目的歷史分布。</p>
        </div>
      </div>
      <div className="mix-list">
        {rows.map((row) => (
          <div className="mix-row" key={row.key}>
            <div>
              <strong>{row.label}</strong>
              <span>{row.count} 筆 · {row.percent}%</span>
            </div>
            <div className="mix-track"><i style={{ width: `${row.percent}%` }} /></div>
          </div>
        ))}
      </div>
    </section>
  );
}

function SignatureModal({ initialSignature, onClose, onSave }) {
  const canvasRef = useRef(null);
  const drawingRef = useRef(false);
  const lastPointRef = useRef({ x: 0, y: 0 });

  useEffect(() => {
    const canvas = canvasRef.current;
    const ratio = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.round(rect.width * ratio);
    canvas.height = Math.round(rect.height * ratio);
    const context = canvas.getContext("2d");
    context.scale(ratio, ratio);
    context.lineWidth = 2.5;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.strokeStyle = "#1f2328";
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, rect.width, rect.height);

    if (!initialSignature) return;
    const image = new Image();
    image.onload = () => context.drawImage(image, 0, 0, rect.width, rect.height);
    image.src = initialSignature;
  }, [initialSignature]);

  function getPoint(event) {
    const rect = canvasRef.current.getBoundingClientRect();
    return {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top
    };
  }

  function startDrawing(event) {
    drawingRef.current = true;
    lastPointRef.current = getPoint(event);
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function draw(event) {
    if (!drawingRef.current) return;
    const point = getPoint(event);
    const context = canvasRef.current.getContext("2d");
    context.beginPath();
    context.moveTo(lastPointRef.current.x, lastPointRef.current.y);
    context.lineTo(point.x, point.y);
    context.stroke();
    lastPointRef.current = point;
  }

  function stopDrawing() {
    drawingRef.current = false;
  }

  function clearSignature() {
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const context = canvas.getContext("2d");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, rect.width, rect.height);
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="患者簽名板">
      <div className="signature-modal">
        <div className="section-heading">
          <div>
            <h3>患者簽名</h3>
            <p>請在白色區域手寫簽名。</p>
          </div>
          <button className="ghost-action" onClick={onClose}>關閉</button>
        </div>
        <canvas
          ref={canvasRef}
          className="signature-canvas"
          onPointerDown={startDrawing}
          onPointerMove={draw}
          onPointerUp={stopDrawing}
          onPointerCancel={stopDrawing}
          onPointerLeave={stopDrawing}
        />
        <div className="actions-row">
          <button className="ghost-action" onClick={clearSignature}>清除</button>
          <button className="primary-action" onClick={() => onSave(canvasRef.current.toDataURL("image/png"))}>儲存簽名</button>
        </div>
      </div>
    </div>
  );
}

function SuccessDialog({ title, message, onClose }) {
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={title}>
      <div className="success-dialog">
        <div className="success-mark">✓</div>
        <h3>{title}</h3>
        <p>{message}</p>
        <button className="primary-action" onClick={onClose}>知道了</button>
      </div>
    </div>
  );
}

function RecordList({ records, selectedId, onSelect, isScrollable = false, isFiveRows = false }) {
  return (
    <div className={`record-stack ${isScrollable ? "scrollable" : ""} ${isFiveRows ? "five-rows" : ""}`}>
      {!records.length && <div className="queue-empty">沒有符合條件的患者。</div>}
      {records.map((record) => (
        <button key={record.id} className={`record-row ${record.id === selectedId ? "active" : ""}`} onClick={() => onSelect(record.id)}>
          <div>
            <strong>{record.name}</strong>
            <span>{record.chartNo} · {treatments[record.treatmentType].label}</span>
          </div>
          <StatusPill tone={record.status}>{statusLabels[record.status]}</StatusPill>
        </button>
      ))}
    </div>
  );
}

function RecordSummary({ record, onOpenPatient }) {
  if (!record) return null;
  return (
    <div className="detail-card">
      <div className="section-heading">
        <div>
          <h3>{record.name} 的當次療程</h3>
          <p>{record.id}</p>
        </div>
        <StatusPill>{statusLabels[record.status]}</StatusPill>
      </div>
      <div className="info-grid">
        <InfoTile label="療程" value={treatments[record.treatmentType].label} />
        <InfoTile label="付款" value={record.paymentPlan === "paid_full" ? "已付清方案" : "單次付款"} />
        <InfoTile label="醫師" value={record.doctor || "未指定"} />
        <InfoTile label="護理師" value={record.nurse || "未指定"} />
      </div>
      <div className="link-card">
        <span>患者表單連結</span>
        <code>{`${window.location.origin || "file://"}?view=patient&record=${record.id}`}</code>
      </div>
      <button className="primary-action" onClick={() => onOpenPatient(record.id)}>開啟患者表單</button>
    </div>
  );
}

function Panel({ eyebrow, title, action, children }) {
  return (
    <section className="panel-card">
      <div className="panel-title">
        <div>
          <p className="eyebrow-text">{eyebrow}</p>
          <h2>{title}</h2>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function InfoTile({ label, value }) {
  return (
    <div className="info-tile">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function TextField({ label, value, onChange, type = "text", hasError = false }) {
  return (
    <label className={`field-control ${hasError ? "is-error" : ""}`}>
      <span>{label}</span>
      <input type={type} value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

function SelectField({ label, value, onChange, options, hasError = false }) {
  return (
    <label className={`field-control ${hasError ? "is-error" : ""}`}>
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map(([key, labelText]) => <option key={key} value={key}>{labelText}</option>)}
      </select>
    </label>
  );
}

function ScaleField({ label, value, onChange, hasError = false }) {
  return (
    <div className={`scale-field ${hasError ? "is-error" : ""}`}>
      <div className="scale-label-row">
        <span>{label}</span>
        <strong>{value || "-"}</strong>
      </div>
      <div className="scale-options">
        {Array.from({ length: 10 }, (_, index) => index + 1).map((score) => (
          <button key={score} className={value === score ? "active" : ""} onClick={() => onChange(score)}>{score}</button>
        ))}
      </div>
    </div>
  );
}

function StatusPill({ children, tone = "" }) {
  return <span className={`status-pill ${tone}`}>{children}</span>;
}

function exportRecordPdf(record) {
  const treatment = treatments[record.treatmentType];
  const paymentText = record.paymentPlan === "paid_full" ? `已付清（買${record.sessions}堂）` : "單次付款";
  const paymentStatus = record.paymentPlan === "paid_full" ? "方案內" : "單次付款";
  const scoreText = treatment.fields.map((field, index) => `${field} ${record.scores[index] ? `${record.scores[index]} / 10` : "- / 10"}`).join("，");
  const tableRows = Array.from({ length: record.sessions }, (_, index) => {
    const visitNumber = index + 1;
    const isCurrentVisit = visitNumber === (record.visitIndex || 1);
    const mode = isCurrentVisit ? record.mode : "";
    return `
    <tr>
      <td class="center">${visitNumber}</td>
      <td>${escapeHtml(isCurrentVisit ? record.treatmentDate : record.createdAt)}</td>
      <td>${escapeHtml(isCurrentVisit ? scoreText : treatment.fields.map((field) => `${field} - / 10`).join("，"))}</td>
      <td class="mode-cell">${["M1", "M2", "M3", "M4"].map((item) => `<span>${mode === item ? "☑" : "☐"}${item}</span>`).join("")}</td>
      <td class="center">${escapeHtml(isCurrentVisit ? record.intensity : "")}</td>
      <td>${escapeHtml(paymentStatus)}</td>
      <td class="center">${record.signature && isCurrentVisit ? "已簽名" : "尚未簽名"}</td>
      <td>${escapeHtml(record.nurse || "")}</td>
    </tr>
  `;
  }).join("");
  const html = `
    <!doctype html>
    <html lang="zh-Hant">
      <head>
        <meta charset="utf-8" />
        <title>${escapeHtml(treatment.label)} 治療紀錄表</title>
        <style>
          @page { size: A4 landscape; margin: 8mm; }
          * { box-sizing: border-box; }
          body { margin: 0; color: #111; font-family: "Noto Sans TC", "PingFang TC", -apple-system, BlinkMacSystemFont, sans-serif; font-size: 13px; }
          .top-rule { height: 6px; margin: -8mm -8mm 14px; background: #202020; }
          header { position: relative; display: grid; place-items: center; min-height: 48px; }
          h1 { margin: 0; font-size: 22px; letter-spacing: .04em; }
          .clinic { position: absolute; right: 0; top: 4px; color: #555; font-size: 12px; }
          .meta-grid { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 18px 28px; margin: 22px 0 24px; font-size: 15px; font-weight: 700; }
          .meta-grid span { display: inline-block; min-width: 128px; margin-left: 8px; padding: 0 10px 3px; border-bottom: 1px solid #777; }
          table { width: 100%; border-collapse: collapse; table-layout: fixed; }
          th, td { min-height: 44px; padding: 10px 8px; border: 1px solid #9a9a9a; vertical-align: top; }
          th { background: #e9e5e3; text-align: center; font-weight: 800; }
          tbody tr:nth-child(odd) td { background: #f3f3f3; }
          .center { text-align: center; font-weight: 700; }
          .mode-cell { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 10px; min-height: 56px; }
          .mode-cell span { white-space: nowrap; }
          footer { display: flex; justify-content: space-between; margin-top: 18px; color: #555; font-size: 12px; }
        </style>
      </head>
      <body>
        <div class="top-rule"></div>
        <header>
          <h1>${escapeHtml(treatment.label)} 治療紀錄表</h1>
          <div class="clinic">涵恩婦產科診所</div>
        </header>
        <main>
          <div class="meta-grid">
            <div>姓名：<span>${escapeHtml(record.name)}</span></div>
            <div>生日：<span>${escapeHtml(record.birthday || "")}</span></div>
            <div>病歷號：<span>${escapeHtml(record.chartNo)}</span></div>
            <div>付款方式：<span>${escapeHtml(paymentText)}</span></div>
            <div>購買堂數：<span>${record.sessions}</span></div>
            <div></div>
          </div>
          <table>
            <thead>
              <tr>
                <th style="width:7%">次數</th>
                <th style="width:11%">日期</th>
                <th style="width:18%">患者填寫紀錄</th>
                <th style="width:15%">模式</th>
                <th style="width:10%">強度</th>
                <th style="width:14%">單次付款狀態</th>
                <th style="width:13%">客人簽名</th>
                <th style="width:12%">護理師</th>
              </tr>
            </thead>
            <tbody>${tableRows}</tbody>
          </table>
        </main>
        <footer>
          <span>當次代碼：${escapeHtml(record.id)}</span>
          <span>匯出時間：${new Date().toLocaleString("zh-TW")}</span>
        </footer>
        <script>
          window.addEventListener("load", () => {
            window.focus();
            window.print();
          });
        </script>
      </body>
    </html>
  `;
  const popup = window.open("", "_blank");
  if (popup) {
    popup.document.open();
    popup.document.write(html);
    popup.document.close();
    return;
  }
  const url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${record.chartNo}-${record.name}-療程紀錄.html`;
  link.click();
  URL.revokeObjectURL(url);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function normalizeRecord(record) {
  const treatment = treatments[record.treatmentType] || treatments["magnetic-chair"];
  const scores = Array.isArray(record.scores) ? record.scores : [];
  const sessions = Math.max(1, Number(record.sessions) || 1);
  const visitIndex = Math.min(Math.max(1, Number(record.visitIndex) || 1), sessions);
  return {
    ...record,
    sessions,
    visitIndex,
    treatmentDate: record.treatmentDate || normalizeDate(record.createdAt || record.updatedAt),
    mode: record.mode || "M1",
    intensity: normalizeIntensity(record.intensity),
    createdAt: record.createdAt || normalizeDate(record.updatedAt) || new Date().toISOString().slice(0, 10),
    scores: treatment.fields.map((_, index) => scores[index] ?? null),
    signature: record.signature || "",
    revenue: Number(record.revenue) || 0
  };
}

function findExistingCourse(records, form) {
  const chartNo = normalizeKey(form.chartNo);
  const idNo = normalizeKey(form.idNo);
  const birthday = normalizeDate(form.birthday);
  return records.find((record) => {
    const sameTreatment = record.treatmentType === form.treatmentType;
    const sameChart = chartNo && normalizeKey(record.chartNo) === chartNo;
    const sameId = idNo && normalizeKey(record.idNo) === idNo;
    const sameNameBirthday = normalizeKey(record.name) === normalizeKey(form.name) && normalizeDate(record.birthday) === birthday;
    const courseStillOpen = record.status !== "completed" || (record.visitIndex || 1) < (record.sessions || 1);
    return sameTreatment && courseStillOpen && (sameChart || sameId || sameNameBirthday);
  });
}

function hasPatientProgress(record) {
  return Boolean(record.signature) || record.scores.some((score) => Boolean(score)) || ["active", "pending_signature", "completed"].includes(record.status);
}

function formatMissingClinicalFields(missing) {
  const labels = [
    ["treatmentDate", "日期"],
    ["mode", "模式"],
    ["intensity", "強度"],
    ["nurse", "護理師"],
    ["scores", "患者評分"],
    ["signature", "患者簽名"]
  ];
  return labels.filter(([key]) => missing[key]).map(([, label]) => label).join("、");
}

function dedupeCourseRecords(records) {
  const seen = new Set();
  return records.filter((record) => {
    const duplicateKey = [
      normalizeKey(record.chartNo || record.idNo || record.name),
      record.treatmentType,
      record.status === "completed" && (record.visitIndex || 1) >= (record.sessions || 1) ? record.id : "open-course"
    ].join(":");
    if (seen.has(duplicateKey)) return false;
    seen.add(duplicateKey);
    return true;
  });
}

function buildGrowthSeries(records) {
  const now = new Date();
  const months = Array.from({ length: 6 }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth() - 5 + index, 1);
    return {
      key: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`,
      month: `${date.getMonth() + 1}月`,
      count: 0,
      revenue: 0
      ,
      scoreSum: 0,
      scoreCount: 0,
      avgScore: 0
    };
  });

  const monthMap = new Map(months.map((item) => [item.key, item]));
  records.forEach((record) => {
    const key = normalizeDate(record.createdAt || record.updatedAt).slice(0, 7);
    if (!monthMap.has(key)) return;
    const bucket = monthMap.get(key);
    bucket.count += 1;
    bucket.revenue += Number(record.revenue) || 0;
    const numericScores = record.scores.filter((score) => Number.isFinite(score));
    bucket.scoreSum += numericScores.reduce((sum, score) => sum + score, 0);
    bucket.scoreCount += numericScores.length;
  });

  return months.map((item) => ({
    ...item,
    avgScore: item.scoreCount ? item.scoreSum / item.scoreCount : 0
  }));
}

function buildHistoryStats(records) {
  const scores = records.flatMap((record) => record.scores).filter((score) => Number.isFinite(score));
  return {
    totalCount: records.length,
    totalRevenue: records.reduce((sum, record) => sum + Number(record.revenue || 0), 0),
    completion: records.length ? Math.round((records.filter((record) => record.status === "completed").length / records.length) * 100) : 0,
    avgScore: scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : 0
  };
}

function formatMetric(value, metric) {
  if (metric === "revenue") return `NT$${Math.round(value || 0).toLocaleString("zh-TW")}`;
  if (metric === "avgScore") return value ? value.toFixed(1) : "-";
  return String(Math.round(value || 0));
}

function buildSmoothPath(points) {
  if (!points.length) return "";
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  const commands = [`M ${points[0].x} ${points[0].y}`];
  for (let index = 0; index < points.length - 1; index += 1) {
    const current = points[index];
    const next = points[index + 1];
    const previous = points[index - 1] || current;
    const afterNext = points[index + 2] || next;
    const smoothing = 0.18;
    const cp1x = current.x + (next.x - previous.x) * smoothing;
    const cp1y = current.y + (next.y - previous.y) * smoothing;
    const cp2x = next.x - (afterNext.x - current.x) * smoothing;
    const cp2y = next.y - (afterNext.y - current.y) * smoothing;
    commands.push(`C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${next.x} ${next.y}`);
  }
  return commands.join(" ");
}

function generateDemoRecords(count) {
  const names = ["林小姐", "陳小姐", "王小姐", "張小姐", "黃小姐", "李小姐", "吳小姐", "劉小姐", "蔡小姐", "許小姐"];
  const doctors = ["許醫師", "林醫師", "周醫師"];
  const nurses = ["陳護理師", "王護理師", "李護理師"];
  const statuses = ["queued", "active", "pending_signature", "completed"];
  const records = [];

  for (let index = 0; index < count; index += 1) {
    const rand = seededRandom(index + 18);
    const monthOffset = Math.floor(rand() * 6);
    const day = 1 + Math.floor(rand() * 26);
    const createdDate = new Date(2026, 4 - monthOffset, day);
    const treatmentType = rand() > 0.42 ? "magnetic-chair" : "vaginal-laser";
    const treatment = treatments[treatmentType];
    const paymentPlan = rand() > 0.35 ? "paid_full" : "per_visit";
    const sessions = treatmentType === "magnetic-chair" ? 6 + Math.floor(rand() * 5) : 3 + Math.floor(rand() * 3);
    const status = statuses[Math.floor(rand() * statuses.length)];
    const chartNo = `${String.fromCharCode(65 + (index % 20))}${String(180000 + index * 137).slice(0, 6)}`;
    const scores = treatment.fields.map((_, scoreIndex) => {
      if (status === "queued" && scoreIndex > 0) return null;
      return 2 + Math.floor(rand() * 8);
    });
    const revenue = paymentPlan === "paid_full" ? sessions * (treatmentType === "magnetic-chair" ? 2200 : 3800) : treatmentType === "magnetic-chair" ? 2500 : 4500;

    records.push({
      id: `HE-${formatDateKey(createdDate)}-${chartNo}`,
      name: `${names[index % names.length]} ${index + 1}`,
      birthday: `${1982 + (index % 18)}-${String(1 + (index % 12)).padStart(2, "0")}-${String(5 + (index % 20)).padStart(2, "0")}`,
      idNo: `${String.fromCharCode(65 + (index % 20))}${String(123456789 + index * 73).slice(0, 9)}`,
      chartNo,
      treatmentType,
      paymentPlan,
      sessions,
      visitIndex: 1 + Math.floor(rand() * Math.min(sessions, 4)),
      status,
      doctor: doctors[index % doctors.length],
      nurse: nurses[index % nurses.length],
      treatmentDate: formatDate(createdDate),
      mode: `M${1 + Math.floor(rand() * 4)}`,
      intensity: ["20%", "40%", "60%", "80%"][Math.floor(rand() * 4)],
      createdAt: formatDate(createdDate),
      updatedAt: `${formatDate(createdDate)} ${String(9 + (index % 8)).padStart(2, "0")}:${String((index * 7) % 60).padStart(2, "0")}`,
      scores,
      signature: "",
      staffTodo: status === "pending_signature" || (status === "active" && rand() > 0.58),
      revenue
    });
  }

  return records.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

function seededRandom(seed) {
  let value = seed;
  return () => {
    value = (value * 9301 + 49297) % 233280;
    return value / 233280;
  };
}

function formatDate(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function formatDateKey(date) {
  return formatDate(date).replaceAll("-", "");
}

function normalizeDate(value) {
  const text = String(value || "");
  const matched = text.match(/\d{4}-\d{2}-\d{2}/);
  if (matched) return matched[0];
  return new Date().toISOString().slice(0, 10);
}

function normalizeKey(value) {
  return String(value || "").trim().toLowerCase().replace(/\s+/g, "");
}

function normalizeIntensity(value) {
  const numeric = Number(String(value || "").replace("%", ""));
  if (!Number.isFinite(numeric)) return "60%";
  if (numeric <= 30) return "20%";
  if (numeric <= 50) return "40%";
  if (numeric <= 70) return "60%";
  return "80%";
}

function formatNow() {
  return new Date().toLocaleString("zh-TW", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  });
}

createRoot(document.getElementById("root")).render(<App />);
