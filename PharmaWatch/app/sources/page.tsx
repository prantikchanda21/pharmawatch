import type { Metadata } from 'next';
import reference from '@/data/sample/reference.json';
import channels from '@/data/channels.json';

export const metadata: Metadata = {
  title: 'Sources and credits · PharmaWatch',
};

export default function Sources() {
  const sources = [
    [
      'openFDA adverse event reports',
      'FAERS counts represent reports that mention a medicine and a reaction. Multiple medicines and reactions can appear in one report. Exposure denominators are unavailable.',
      'https://open.fda.gov/apis/drug/event/',
    ],
    [
      'US drug labels',
      'Warnings and adverse reaction sections are matched against the available symptom vocabulary. Label coverage varies by formulation, manufacturer and date. An unlisted term needs review.',
      'https://open.fda.gov/apis/drug/label/',
    ],
    [
      'SIDER 4.1',
      'The full importer joins STITCH compound identifiers to preferred terms and extracts frequency information where available. Frequency ranges refer to a source population.',
      'http://sideeffects.embl.de/download/',
    ],
    [
      'RxNorm',
      'The brand pipeline uses RxNav to look up US concepts and their ingredients. Indian formulations have a separate country-specific catalogue.',
      'https://lhncbc.nlm.nih.gov/RxNav/APIs/RxNormAPIs.html',
    ],
    [
      'Indian product formulations',
      'Selected from Satya Babu’s hand-checked medicinenutri.com dataset under CC BY 4.0. PharmaWatch normalizes ingredient names and adds broad therapeutic classes. Check the strength and suffix on the pack.',
      'https://medicinenutri.com/data/',
    ],
    [
      'State boundaries',
      'GeoDataViewer’s simplified India state boundaries, credited to the DataMeet community under CC BY 2.5 India. State names were normalized for joins. City markers use approximate city centres.',
      'https://geodataviewer.com/datasets/boundaries/india-states-boundaries/',
    ],
  ];
  return (
    <main className="mx-auto max-w-4xl space-y-7 px-5 py-12">
      <h1 className="text-4xl font-bold">Sources and credits</h1>
      <p>
        Follow a signal from its reporting population to the public records used
        for comparison.
      </p>
      <section className="rounded-xl border p-5">
        <h2 className="text-xl font-semibold">Bundled reference snapshot</h2>
        <p>
          The sample includes {reference.drugs.length} reference medicines,{' '}
          {reference.faers_background.length} drug–reaction background rows and{' '}
          {reference.known_effects.length} extracted known-effect records. The
          simulator uses these profiles and injects documented clusters. Turn
          off simulated reports to explore voluntary submissions alone.
        </p>
        <details className="mt-3">
          <summary>Inspect the source records</summary>
          <ul className="mt-3 list-disc pl-5">
            {reference.provenance.map((row, i) => (
              <li key={i}>
                <a className="underline" href={row.url}>
                  {row.generic_name}
                </a>{' '}
                · {row.source}
              </li>
            ))}
          </ul>
        </details>
      </section>
      {sources.map(([name, detail, url]) => (
        <section key={name}>
          <h2 className="text-xl font-semibold">{name}</h2>
          <p>{detail}</p>
          <a className="underline" href={url}>
            Visit {name}
          </a>
        </section>
      ))}
      <section>
        <h2 className="text-xl font-semibold">Official reporting</h2>
        <p>
          PharmaWatch submissions stay within this platform. To submit an
          official report, contact{' '}
          <a className="underline" href={channels.pvpi.url}>
            PvPI
          </a>{' '}
          at {channels.pvpi.phone}, use {channels.pvpi.app}, or visit{' '}
          <a className="underline" href={channels.medwatch.url}>
            FDA MedWatch
          </a>
          .
        </p>
      </section>
    </main>
  );
}
