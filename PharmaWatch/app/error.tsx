'use client';
export default function ErrorBoundary({
  reset,
}: {
  error: Error;
  reset: () => void;
}) {
  return (
    <main className="page panel">
      <h1>This view could not load.</h1>
      <p>
        Please retry. Your saved report draft can be reopened from the report
        page.
      </p>
      <button className="btn primary" onClick={reset}>
        Retry
      </button>
    </main>
  );
}
