import { AlertTriangle, ChevronRight, FileText, Info, Loader2, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import { chatErrorMessage } from "../../services/chatService";
import {
  CONTRACTS_CHANGED_EVENT, ContractsService, moneyImpactLabel, notifyContractsChanged,
} from "../../services/contractsService";
import type { ContractNotice } from "../../types/contracts";
import { shortDate } from "../../utils/civilDate";
import { Button } from "../ui/button";

const maxNotices = 4;

export function ContractNoticesCard() {
  const { user } = useAuth();
  const userId = user?.id;
  const [notices, setNotices] = useState<ContractNotice[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    setError(null);
    if (!userId) return;
    void ContractsService.notices().then(data => {
      if (active) setNotices(data);
    }).catch(err => {
      if (active) setError(chatErrorMessage(err, "No se pudieron cargar los avisos de tus contratos."));
    });
    return () => { active = false; };
  }, [userId, reload]);

  useEffect(() => {
    const refresh = () => setReload(value => value + 1);
    window.addEventListener(CONTRACTS_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(CONTRACTS_CHANGED_EVENT, refresh);
  }, []);

  const markRead = async (notice: ContractNotice) => {
    setBusy(notice.versionId);
    try {
      await ContractsService.markRead(notice.versionId);
      setNotices(current => current?.filter(item => item.versionId !== notice.versionId) ?? null);
      notifyContractsChanged();
    } catch (err) {
      setError(chatErrorMessage(err, "No se pudo marcar el aviso como leído."));
    } finally {
      setBusy(null);
    }
  };

  const explain = async (notice: ContractNotice) => {
    setBusy(`explain-${notice.versionId}`);
    setError(null);
    try {
      await ContractsService.explain(notice.versionId);
      notifyContractsChanged();
    } catch (err) {
      setError(chatErrorMessage(err, "No se pudo obtener la explicación."));
    } finally {
      setBusy(null);
    }
  };

  if (!error && (!notices || notices.length === 0)) return null;

  return (
    <section className="space-y-4 rounded-xl border border-amber-300/60 bg-amber-50/60 p-5 dark:border-amber-500/30 dark:bg-amber-500/5"
      aria-label="Avisos de tus contratos">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold"><FileText className="h-4 w-4" /> Novedades en tus contratos</h2>
        <Button asChild size="sm" variant="ghost"><Link to="/contracts">Ver contratos <ChevronRight className="h-4 w-4" /></Link></Button>
      </div>
      {error ? (
        <div role="alert" className="space-y-2 text-sm text-negative">
          <p>{error}</p>
          <Button size="sm" variant="outline" onClick={() => setReload(value => value + 1)}>Reintentar</Button>
        </div>
      ) : (
        <ul className="space-y-3">
          {notices!.slice(0, maxNotices).map(notice => (
            <li key={notice.versionId} className="rounded-lg border bg-card p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="flex items-center gap-2 font-medium">
                  {notice.severity === "money"
                    ? <AlertTriangle className="h-4 w-4 text-amber-600" aria-label="Importante" />
                    : <Info className="h-4 w-4 text-sky-600" aria-label="Informativo" />}
                  {notice.company}
                </p>
                <div className="flex flex-wrap gap-2">
                  {notice.status === "stored" && (
                    <Button size="sm" disabled={busy !== null} onClick={() => void explain(notice)}>
                      {busy === `explain-${notice.versionId}` ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                      {busy === `explain-${notice.versionId}` ? "Leyendo…" : "Explícamelo"}
                    </Button>
                  )}
                  <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void markRead(notice)}>
                    {busy === notice.versionId && <Loader2 className="h-4 w-4 animate-spin" />}
                    {notice.status === "stored" ? "Ya lo vi" : "Entendido"}
                  </Button>
                </div>
              </div>
              {notice.status === "stored" ? (
                <p className="mt-1 text-sm text-muted-foreground">
                  Llegó un documento nuevo{notice.subject ? `: "${notice.subject}"` : ""}. Está guardado sin explicar.
                </p>
              ) : (
                <>
                  {notice.summary && <p className="mt-1 text-sm text-muted-foreground">{notice.summary}</p>}
                  <p className="mt-2 text-xs font-medium">
                    {moneyImpactLabel(notice.moneyImpact, notice.impactAmount)}
                    {notice.effectiveDate && ` · Desde el ${shortDate(notice.effectiveDate)}`}
                  </p>
                  {notice.actionDescription && (
                    <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
                      {notice.actionDescription}
                      {notice.actionDeadline && ` Fecha límite: ${shortDate(notice.actionDeadline)}.`}
                    </p>
                  )}
                </>
              )}
            </li>
          ))}
          {notices!.length > maxNotices && (
            <li className="text-sm text-muted-foreground">
              Y {notices!.length - maxNotices} aviso(s) más en <Link className="underline" to="/contracts">Contratos</Link>.
            </li>
          )}
        </ul>
      )}
    </section>
  );
}
