/**
 * What just happened, said in the corner.
 *
 * Good news leaves by itself; a warning or a failure stays until it is
 * dismissed, because a person looking elsewhere has to find it.
 */

import { Button, IconButton } from "@primer/react";
import { AlertIcon, CheckCircleFillIcon, InfoIcon, StopIcon, XIcon, type Icon } from "@primer/octicons-react";
import { useEffect } from "react";

import { t } from "../i18n/index.js";
import type { Report } from "./command.js";

const ICONS: Readonly<Record<Report["tone"], Icon>> = {
  info: InfoIcon,
  success: CheckCircleFillIcon,
  warning: AlertIcon,
  critical: StopIcon,
};

/** How long good news stays, in milliseconds: longer when there is more to read. */
function stay(report: Report): number | undefined {
  if (report.tone === "warning" || report.tone === "critical") return undefined;
  return report.detail || report.action ? 9000 : 5000;
}

export function Toast({ report, onClose }: { readonly report: Report; readonly onClose: () => void }): React.JSX.Element {
  useEffect(() => {
    const time = stay(report);
    if (time === undefined) return;
    const timer = setTimeout(onClose, time);
    return () => clearTimeout(timer);
    // A new report starts its own time; a new `onClose` does not.
  }, [report]);

  const Icon = ICONS[report.tone];
  return (
    <div className="yk-toast" data-tone={report.tone} role={report.tone === "critical" ? "alert" : "status"}>
      <Icon />
      <div className="yk-toast-text">
        <strong>{report.title}</strong>
        {report.detail && <span>{report.detail}</span>}
      </div>
      {report.action && (
        <Button
          size="small"
          onClick={() => {
            onClose();
            report.action?.run();
          }}
        >
          {report.action.label}
        </Button>
      )}
      <IconButton icon={XIcon} size="small" variant="invisible" aria-label={t("Dismiss")} onClick={onClose} />
    </div>
  );
}
