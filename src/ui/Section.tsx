/** One boxed part of a page, titled. */

import { Heading } from "@primer/react";

export interface SectionProps {
  readonly title: React.ReactNode;
  /** A line under the title, saying what the part is for. */
  readonly detail?: React.ReactNode;
  /** On the right of the title. */
  readonly end?: React.ReactNode;
  readonly children?: React.ReactNode;
}

export function Section({ title, detail, end, children }: SectionProps): React.JSX.Element {
  return (
    <section className="yk-region">
      <header className="yk-region-head">
        <div>
          <Heading as="h2" variant="small">
            {title}
          </Heading>
          {detail && <p className="yk-region-detail">{detail}</p>}
        </div>
        {end}
      </header>
      {children && <div className="yk-region-body">{children}</div>}
    </section>
  );
}
