"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, Save, Send } from "lucide-react";
import { api, ApiError, money } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { labelFor, type Catalog, type Currency, type GroupInput, type LabCase, type Notation, type Quote } from "@/lib/lab";
import { defOf, emptyGroup, pricedGroups, syncGroup, toApiGroup, validateGroups } from "@/lib/labForm";
import { useFetch } from "@/lib/useFetch";
import { Alert, Field, PageHead, Spinner } from "../ui";
import ToothChart from "./ToothChart";
import GroupEditor from "./GroupEditor";
import CaseFiles from "./CaseFiles";
import QuotePanel from "./QuotePanel";

const STEPS = ["Case", "Restorations", "Details", "Files", "Review"];

// The "New case" wizard: five short steps from patient details to sending. The case is saved as a draft when
// you reach the file step, so nothing is lost if you leave, and files can be attached to a real case.
export default function CaseForm() {
  const router = useRouter();
  const params = useSearchParams();
  const { user } = useAuth();
  const draftParam = params.get("draft");
  const { data: catalog, error: catalogError } = useFetch<Catalog>("/public/lab/catalog");
  const { data: addr } = useFetch<{ address: Record<string, string> | null }>("/lab/address");

  const [step, setStep] = useState(0);
  const [draftId, setDraftId] = useState<string | null>(draftParam);
  const [saved, setSaved] = useState<LabCase | null>(null);
  const [loadedDraft, setLoadedDraft] = useState(!draftParam);

  const [patient, setPatient] = useState("");
  const [doctor, setDoctor] = useState("");
  const [clinic, setClinic] = useState("");
  const [currency, setCurrency] = useState<Currency>("USD");
  const [notation, setNotation] = useState<Notation>("fdi");
  const [groups, setGroups] = useState<GroupInput[]>([emptyGroup()]);
  const [active, setActive] = useState(0);
  const [implantLibrary, setImplantLibrary] = useState("");
  const [scanbody, setScanbody] = useState("");
  const [occlusion, setOcclusion] = useState("");
  const [contacts, setContacts] = useState("");
  const [pinkPorcelain, setPinkPorcelain] = useState(false);
  const [rush, setRush] = useState(false);
  const [instructions, setInstructions] = useState("");
  const [requireDesignApproval, setRequireDesignApproval] = useState(false);
  const [physicalDelivery, setPhysicalDelivery] = useState(false);

  const [quote, setQuote] = useState<Quote | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Resume a draft.
  useEffect(() => {
    if (!draftParam) return;
    let alive = true;
    api
      .get<{ case: LabCase }>(`/lab/cases/${draftParam}`)
      .then(({ case: c }) => {
        if (!alive) return;
        if (c.status !== "draft") return router.replace(`/app/lab/cases/${c.id}`);
        setSaved(c);
        setPatient(c.patient);
        setDoctor(c.doctor);
        setClinic(c.clinic);
        setCurrency(c.currency);
        setNotation(c.notation);
        setGroups(
          c.groups.map((g) => ({
            restoration: g.restoration,
            material: g.material,
            teeth: g.teeth,
            waxupPurpose: g.waxupPurpose ?? "",
            bridge: g.bridge ? { connection: g.bridge.connection, ponticDesign: g.bridge.ponticDesign ?? undefined, notes: g.bridge.notes, roles: g.bridge.roles } : null,
          })),
        );
        setImplantLibrary(c.implantLibrary);
        setScanbody(c.scanbody);
        setOcclusion(c.occlusion);
        setContacts(c.contacts);
        setPinkPorcelain(c.pinkPorcelain);
        setRush(c.rush);
        setInstructions(c.instructions);
        setRequireDesignApproval(c.requireDesignApproval);
        setPhysicalDelivery(c.physicalDelivery);
        setLoadedDraft(true);
      })
      .catch(() => alive && (setError("We could not open that draft."), setLoadedDraft(true)));
    return () => {
      alive = false;
    };
  }, [draftParam, router]);

  const doctorName = doctor || (draftParam ? "" : user?.name ?? "");
  const complete = useMemo(() => (catalog ? pricedGroups(groups, catalog) : []), [groups, catalog]);

  // Live price, a moment after the last change.
  const quoteKey = JSON.stringify([currency, complete.map(toApiGroup), pinkPorcelain, rush]);
  useEffect(() => {
    if (!complete.length) return;
    let alive = true;
    const t = setTimeout(() => {
      api
        .post<{ quote: Quote }>("/public/lab/quote", { currency, groups: complete.map(toApiGroup), pinkPorcelain, rush })
        .then((d) => alive && setQuote(d.quote))
        .catch(() => alive && setQuote(null));
    }, 350);
    return () => {
      alive = false;
      clearTimeout(t);
    };
    // quoteKey summarises every input of the quote
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quoteKey]);

  if (catalogError) return <Alert>Could not load the case form. Please refresh the page.</Alert>;
  if (!catalog || !loadedDraft) {
    return (
      <div className="center">
        <Spinner />
      </div>
    );
  }

  const hasImplant = groups.some((g) => defOf(catalog, g.restoration)?.implant);
  const shownQuote = complete.length ? quote : null;

  const payload = () => ({
    currency,
    patient: patient.trim(),
    doctor: doctorName.trim(),
    clinic: clinic.trim(),
    notation,
    groups: groups.map(toApiGroup),
    implantLibrary: implantLibrary.trim(),
    scanbody: scanbody.trim(),
    occlusion: occlusion.trim(),
    contacts: contacts.trim(),
    pinkPorcelain,
    rush,
    instructions: instructions.trim(),
    requireDesignApproval,
    physicalDelivery,
  });

  function toggleTooth(id: string) {
    setGroups((all) =>
      all.map((g, i) => {
        if (i !== active) return g;
        const teeth = g.teeth.includes(id) ? g.teeth.filter((t) => t !== id) : [...g.teeth, id];
        return syncGroup({ ...g, teeth }, catalog!);
      }),
    );
  }

  const problem = (to: number): string | null => {
    if (to > 0 && !patient.trim()) return "Enter the patient name or your case ID.";
    if (to > 1) {
      const g = validateGroups(groups, catalog, "x"); // implant library is checked on the next step
      if (g) return g;
    }
    if (to > 2) {
      const g = validateGroups(groups, catalog, implantLibrary);
      if (g) return g;
    }
    return null;
  };

  async function saveDraft() {
    const body = payload();
    const d = draftId ? await api.patch<{ case: LabCase }>(`/lab/cases/${draftId}`, body) : await api.post<{ case: LabCase }>("/lab/cases", body);
    setSaved(d.case);
    if (!draftId) {
      setDraftId(d.case.id);
      window.history.replaceState(null, "", `/app/lab/new?draft=${d.case.id}`);
    }
    return d.case;
  }

  async function reloadDraft() {
    if (!draftId) return;
    const d = await api.get<{ case: LabCase }>(`/lab/cases/${draftId}`);
    setSaved(d.case);
  }

  async function go(to: number) {
    setError("");
    if (to > step) {
      const p = problem(to);
      if (p) return setError(p);
      if (to >= 3 && step < 3) {
        setBusy(true);
        try {
          await saveDraft();
        } catch (e) {
          setError(e instanceof ApiError ? e.message : "Could not save your case. Please try again.");
          return;
        } finally {
          setBusy(false);
        }
      }
      if (to === 4 && !saved?.files.some((f) => f.category === "scan" && f.ready)) return setError("Attach at least one scan file before reviewing.");
    }
    setStep(to);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function exitDraft() {
    setError("");
    const p = problem(3);
    if (p) return setError(`${p} Finish this part first, or leave to discard the draft.`);
    setBusy(true);
    try {
      await saveDraft();
      router.push("/app/lab/cases");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not save your draft.");
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    if (!draftId) return;
    setError("");
    if (physicalDelivery && !addr?.address) return setError("Physical delivery needs a saved delivery address. Add it, or turn physical delivery off.");
    setBusy(true);
    try {
      await saveDraft(); // makes sure the server has exactly what is on screen
      const d = await api.post<{ case: LabCase }>(`/lab/cases/${draftId}/submit`);
      router.push(`/app/lab/cases/${d.case.id}?sent=1`);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not send the case. Please try again.");
      setBusy(false);
    }
  }

  const showAside = step >= 1;
  const filesReady = saved?.files.filter((f) => ["scan", "photo", "xray"].includes(f.category)) ?? [];

  return (
    <div className="stack">
      <PageHead eyebrow="Lab" title="New case">
        Tell us about the patient, choose what to design, attach your scans and send it. You can leave at any time: your case is kept as a draft.
      </PageHead>

      <ol className="stepper" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li key={s} data-state={i === step ? "now" : i < step ? "done" : "todo"}>
            <button type="button" disabled={i > step || busy} onClick={() => i < step && go(i)} aria-current={i === step ? "step" : undefined}>
              <span>{i < step ? <Check size={14} /> : i + 1}</span>
              {s}
            </button>
          </li>
        ))}
      </ol>

      {error ? <Alert>{error}</Alert> : null}

      <div className={showAside ? "wizard with-aside" : "wizard"}>
        <div className="wizard-main">
          {step === 0 ? (
            <div className="card">
              <h3 style={{ marginBottom: "1.2rem" }}>Case details</h3>
              <Field label="Patient name or your case ID" value={patient} onChange={(e) => setPatient(e.target.value)} placeholder="e.g. Mona A. or CASE-2041" maxLength={150} />
              <div className="grid grid-2" style={{ gap: "0 1.2rem" }}>
                <Field label="Doctor" value={doctorName} onChange={(e) => setDoctor(e.target.value)} />
                <Field label="Clinic or laboratory" value={clinic} onChange={(e) => setClinic(e.target.value)} />
              </div>
              <div className="grid grid-2" style={{ gap: "0 1.2rem" }}>
                <div className="field">
                  <span>Currency</span>
                  <div className="seg" role="group" aria-label="Currency">
                    {(["USD", "EGP"] as Currency[]).map((c) => (
                      <button key={c} type="button" aria-pressed={currency === c} onClick={() => setCurrency(c)}>
                        {c}
                      </button>
                    ))}
                  </div>
                  <small className="hint">Prices and payment methods follow the currency.</small>
                </div>
                <div className="field">
                  <span>Tooth numbering</span>
                  <div className="seg" role="group" aria-label="Tooth numbering">
                    {([["fdi", "FDI"], ["universal", "Universal"], ["palmer", "Palmer"]] as [Notation, string][]).map(([n, label]) => (
                      <button key={n} type="button" aria-pressed={notation === n} onClick={() => setNotation(n)}>
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          ) : null}

          {step === 1 ? (
            <div className="stack">
              <div className="card">
                <div className="row" style={{ justifyContent: "space-between", marginBottom: "0.4rem" }}>
                  <h3>Tooth chart</h3>
                  <div className="seg" role="group" aria-label="Tooth numbering">
                    {([["fdi", "FDI"], ["universal", "Universal"], ["palmer", "Palmer"]] as [Notation, string][]).map(([n, label]) => (
                      <button key={n} type="button" aria-pressed={notation === n} onClick={() => setNotation(n)}>
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <p className="hint" style={{ marginBottom: "0.6rem" }}>Click teeth to add them to restoration {active + 1}. Teeth used by another restoration are shown in its color.</p>
                <ToothChart teeth={catalog.teeth} notation={notation} groups={groups} active={active} onToggle={toggleTooth} />
              </div>
              <GroupEditor catalog={catalog} notation={notation} groups={groups} active={active} setActive={setActive} onChange={setGroups} />
            </div>
          ) : null}

          {step === 2 ? (
            <div className="card">
              <h3 style={{ marginBottom: "1.2rem" }}>Prescription details</h3>
              {hasImplant ? (
                <div className="grid grid-2" style={{ gap: "0 1.2rem" }}>
                  <Field label="Implant system / library" value={implantLibrary} onChange={(e) => setImplantLibrary(e.target.value)} placeholder="e.g. Straumann BLX" hint="Required for implant work." />
                  <Field label="Scanbody" value={scanbody} onChange={(e) => setScanbody(e.target.value)} placeholder="e.g. Straumann scanbody" />
                </div>
              ) : null}
              <div className="grid grid-2" style={{ gap: "0 1.2rem" }}>
                <Field label="Occlusion" value={occlusion} onChange={(e) => setOcclusion(e.target.value)} placeholder="e.g. Light contact" />
                <Field label="Contacts" value={contacts} onChange={(e) => setContacts(e.target.value)} placeholder="e.g. Normal" />
              </div>
              <label className="field">
                <span>Instructions for the designer</span>
                <textarea className="input" rows={4} value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="Shade, emergence profile, anatomy, anything we should know…" maxLength={4000} />
              </label>
              <div className="options">
                <label className="check">
                  <input type="checkbox" checked={pinkPorcelain} onChange={(e) => setPinkPorcelain(e.target.checked)} />
                  <span>
                    <b>Pink porcelain / gingival design</b>
                    <small>Adds a gingival design for every tooth.</small>
                  </span>
                </label>
                <label className="check">
                  <input type="checkbox" checked={rush} onChange={(e) => setRush(e.target.checked)} />
                  <span>
                    <b>Rush case (+{catalog.rushPercent}%)</b>
                    <small>Priority handling for urgent cases.</small>
                  </span>
                </label>
                <label className="check">
                  <input type="checkbox" checked={requireDesignApproval} onChange={(e) => setRequireDesignApproval(e.target.checked)} />
                  <span>
                    <b>I want to review and approve the design</b>
                    <small>You will see the design in 3D and approve it, or ask for changes, before the case is finished.</small>
                  </span>
                </label>
                <label className="check">
                  <input type="checkbox" checked={physicalDelivery} onChange={(e) => setPhysicalDelivery(e.target.checked)} />
                  <span>
                    <b>Physical delivery</b>
                    <small>
                      Send a physical item to my clinic.{" "}
                      {physicalDelivery && addr && !addr.address ? (
                        <Link href="/app/lab/address" target="_blank" style={{ color: "var(--gold-light)", textDecoration: "underline" }}>
                          Add your delivery address
                        </Link>
                      ) : null}
                    </small>
                  </span>
                </label>
              </div>
            </div>
          ) : null}

          {step === 3 && draftId ? (
            <CaseFiles caseId={draftId} files={saved?.files ?? []} catalog={catalog} onChanged={reloadDraft} />
          ) : null}

          {step === 4 ? (
            <div className="stack">
              <div className="card">
                <h3 style={{ marginBottom: "1rem" }}>Check your case</h3>
                <dl className="summary">
                  <dt>Patient / case</dt><dd>{patient}</dd>
                  <dt>Doctor · clinic</dt><dd>{[doctorName, clinic].filter(Boolean).join(" · ") || "—"}</dd>
                  <dt>Currency</dt><dd>{currency}</dd>
                  {groups.map((g, i) => (
                    <div key={i} style={{ display: "contents" }}>
                      <dt>Restoration {i + 1}</dt>
                      <dd>
                        {g.restoration} · {g.material} · {labelFor(g.teeth, catalog.teeth, notation)}
                        {g.bridge ? <small className="hint" style={{ display: "block" }}>{g.bridge.connection}: {g.bridge.roles.map((r) => `${labelFor([r.tooth], catalog.teeth, notation)} ${r.role}`).join(", ")}</small> : null}
                      </dd>
                    </div>
                  ))}
                  {hasImplant ? (<><dt>Implant library</dt><dd>{implantLibrary}{scanbody ? ` · ${scanbody}` : ""}</dd></>) : null}
                  {occlusion || contacts ? (<><dt>Occlusion · contacts</dt><dd>{[occlusion, contacts].filter(Boolean).join(" · ")}</dd></>) : null}
                  <dt>Options</dt>
                  <dd>
                    {[pinkPorcelain && "Pink porcelain", rush && `Rush +${catalog.rushPercent}%`, requireDesignApproval && "Design approval", physicalDelivery && "Physical delivery"].filter(Boolean).join(" · ") || "None"}
                  </dd>
                  {instructions ? (<><dt>Instructions</dt><dd style={{ whiteSpace: "pre-wrap" }}>{instructions}</dd></>) : null}
                  <dt>Files</dt><dd>{filesReady.length} attached ({filesReady.filter((f) => f.category === "scan").length} scan{filesReady.filter((f) => f.category === "scan").length === 1 ? "" : "s"})</dd>
                </dl>
              </div>
              <div className="alert alert-info" style={{ marginBottom: 0 }}>
                After you send the case, EDS reviews it and approves the final price{shownQuote?.estimate != null ? ` (estimated ${money(shownQuote.estimate, currency)})` : ""}. You pay only after that.
              </div>
            </div>
          ) : null}

          <div className="wizard-nav">
            <button type="button" className="btn btn-ghost" onClick={exitDraft} disabled={busy || (step < 2 && !draftId && !patient)}>
              <Save size={15} /> Save draft and leave
            </button>
            <span className="spacer" />
            {step > 0 ? (
              <button type="button" className="btn" onClick={() => go(step - 1)} disabled={busy}>
                <ArrowLeft size={15} /> Back
              </button>
            ) : null}
            {step < 4 ? (
              <button type="button" className="btn btn-primary" onClick={() => go(step + 1)} disabled={busy}>
                {busy ? "Saving…" : "Continue"} <ArrowRight size={15} />
              </button>
            ) : (
              <button type="button" className="btn btn-primary" onClick={send} disabled={busy}>
                {busy ? "Sending…" : "Send the case"} <Send size={15} />
              </button>
            )}
          </div>
        </div>

        {showAside ? (
          <div className="wizard-aside">
            <QuotePanel quote={shownQuote} currency={currency} rush={rush} />
          </div>
        ) : null}
      </div>
    </div>
  );
}
