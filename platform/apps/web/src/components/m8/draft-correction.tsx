'use client';

import {useRef} from 'react';
import {changesText,draftChoices,savedChoice,unconfirmedCorrection,type DraftChoice,type Kept} from '@/lib/m8/draft-correction';
import {factLabel,factValue,type DocumentProjection} from '@/lib/m8/grounded-document';
import styles from './grounded-document.module.css';

const KEPT:Record<Kept,string>={critical:'Always included: critical finding',missing:'Always included: the value is missing',replacement:'Always included: a replacement paragraph cites it'};
const words=(value:unknown)=>typeof value==='string'?value.replaceAll('_',' '):'source';

/** Chooses which figures and quotes of the document's own sources the next revision holds. The page that shows it sends the request. */
export function DraftCorrection({document:d,chosen,unconfirmed,busy,problem,choose,save}:{document:DocumentProjection;chosen:DraftChoice|null;unconfirmed:boolean;busy:boolean;problem:string;choose:(next:DraftChoice|null)=>void;save:(chosen:DraftChoice)=>void}){
  const heading=useRef<HTMLHeadingElement>(null),{facts,quotes}=draftChoices(d),now=chosen??savedChoice(d);
  const toggle=(kind:'facts'|'quotes',key:string)=>choose({...now,[kind]:now[kind].includes(key)?now[kind].filter(k=>k!==key):[...now[kind],key]});
  const sources=d.sources.filter(s=>facts.some(f=>f.sourceId===s.sourceId)||quotes.some(q=>q.sourceId===s.sourceId));
  return <section className="card col" aria-labelledby="document-correction"><h2 id="document-correction" ref={heading} tabIndex={-1}>Correct this draft</h2>
    <p className="sm mu">Choose which figures and quotes the document holds. They are copied from its sources, so you cannot type over a figure. If a source is wrong, correct the source and ask for a new document.</p>
    <p className="sm mu">Your choice is saved as a new revision without a review. This version and its review stay as they are. You need write access to drafts, and you cannot review your own revision.</p>
    {unconfirmed&&<p className="call wa sm" id="correction-unconfirmed">{unconfirmedCorrection}</p>}
    <details open={chosen!==null||undefined}><summary>Choose figures and quotes</summary><div className="col">
      {sources.map(s=><fieldset key={s.sourceId} className={styles.choices}><legend>{words(s.manifest.body.parameters.evidenceRole)}</legend>
        {facts.filter(f=>f.sourceId===s.sourceId).map(f=><label key={f.key} className={styles.choice}><input type="checkbox" checked={f.kept!==null||now.facts.includes(f.key)} disabled={busy||f.kept!==null} onChange={()=>toggle('facts',f.key)}/>
          <span><b>{factLabel(f.fact)}: {factValue(f.fact)}</b><span className="xs mu">{f.fact.id}{f.kept&&` · ${KEPT[f.kept]}`}</span></span></label>)}
        {quotes.filter(q=>q.sourceId===s.sourceId).map(q=><label key={q.key} className={styles.choice}><input type="checkbox" checked={now.quotes.includes(q.key)} disabled={busy} onChange={()=>toggle('quotes',q.key)}/>
          <span><b>Quote: {q.paragraph.text}</b><span className="xs mu">{q.paragraph.id} · untrusted source text</span></span></label>)}
      </fieldset>)}
    </div></details>
    <p id="correction-changes" className="sm" role="status">{problem||changesText(d,now)}</p>
    <div className="row" style={{flexWrap:'wrap'}}><button className="btn p" type="button" disabled={busy} aria-describedby={`correction-changes${unconfirmed?' correction-unconfirmed':''}`} onClick={()=>save(now)}>Save as a new revision</button>
      {chosen&&<button className="btn" type="button" disabled={busy} onClick={()=>{choose(null);heading.current?.focus();}}>Undo my choices</button>}</div>
  </section>;
}
