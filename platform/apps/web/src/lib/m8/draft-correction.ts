import {canonical} from '@gefi/schemas/domain/common';
import {DocumentError,type DocumentProjection} from './grounded-document';

/**
 * What a person may change in a source-bound draft: which figures and quotes of its own sources it holds. The service
 * writes the numbers and the quoted words itself, so a figure cannot be typed over, and a wrong source needs a new
 * document. A correction is stored as a new revision. The earlier one and its review stay as they are.
 */
export type DraftChoice={facts:string[];quotes:string[]};
export type Kept='critical'|'missing'|'replacement';
type SourceFact=DocumentProjection['sources'][number]['payload']['facts'][number];
export type FactChoice={key:string;sourceId:string;fact:SourceFact;kept:Kept|null};
export type QuoteChoice={key:string;sourceId:string;paragraph:{id:string;text:string}};
export type DraftPlan={citations:{sourceId:string;factId:string;unit:string;currency:string|null}[];quotes:{sourceId:string;paragraphId:string}[]};

// The limits of POST /v1/generative/drafts/:id/revisions.
const MAX_CITATIONS=256,MAX_QUOTES=64,MAX_BYTES=16384;
/** An identity holds no slash, so the key names one entry of one source. */
const key=(sourceId:string,id:string)=>`${sourceId}/${id}`;
const record=(value:unknown):Record<string,unknown>=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
const list=(value:unknown):unknown[]=>Array.isArray(value)?value:[];

/** The figures that the replacement paragraphs of a disclosure cite. The service refuses a revision without them. */
function replacementKeys(d:DocumentProjection){
  return new Set(list(d.specific.redlines).flatMap(change=>list(record(change).replacement)).map(item=>{const c=record(record(item).citation);return key(String(c.sourceId),String(c.factId));}));
}
export function draftChoices(d:DocumentProjection){
  const replaced=replacementKeys(d);
  const facts:FactChoice[]=d.sources.flatMap(s=>s.payload.facts.map(fact=>{const id=key(s.sourceId,fact.id);
    return {key:id,sourceId:s.sourceId,fact,kept:fact.severity==='critical'?'critical' as const:fact.value===null?'missing' as const:replaced.has(id)?'replacement' as const:null};}));
  // A scenario narrative holds figures only: the service refuses quotes in it.
  const quotes:QuoteChoice[]=d.capability==='scenario-narrative-engine'?[]:d.sources.flatMap(s=>s.payload.paragraphs.map(paragraph=>({key:key(s.sourceId,paragraph.id),sourceId:s.sourceId,paragraph})));
  return {facts,quotes};
}
/** What the saved draft holds now, in its order. */
export function savedChoice(d:DocumentProjection):DraftChoice{
  return {facts:[...new Set(d.draft.facts.map(f=>key(f.citation.sourceId,f.id)))],quotes:[...new Set(d.draft.quotes.map(q=>key(q.sourceId,q.paragraphId)))]};
}
export function choiceChanges(d:DocumentProjection,chosen:DraftChoice){
  const saved=savedChoice(d),added=(now:string[],before:string[])=>now.filter(k=>!before.includes(k)).length;
  return {factsAdded:added(chosen.facts,saved.facts),factsRemoved:added(saved.facts,chosen.facts),quotesAdded:added(chosen.quotes,saved.quotes),quotesRemoved:added(saved.quotes,chosen.quotes)};
}
const count=(n:number,word:string)=>`${n} ${word}${n===1?'':'s'}`;
export function changesText(d:DocumentProjection,chosen:DraftChoice){
  const c=choiceChanges(d,chosen),part=(word:string,facts:number,quotes:number)=>{const items=[facts&&count(facts,'figure'),quotes&&count(quotes,'quote')].filter(Boolean);return items.length?`${word}: ${items.join(' and ')}.`:'';};
  return [part('Added',c.factsAdded,c.quotesAdded),part('Removed',c.factsRemoved,c.quotesRemoved)].filter(Boolean).join(' ')||'No change yet.';
}

/** Entries that stay keep their place, and added ones follow in the order of the sources. */
const ordered=(chosen:string[],saved:string[],all:string[])=>[...saved.filter(k=>chosen.includes(k)),...all.filter(k=>chosen.includes(k)&&!saved.includes(k))];
export function draftPlan(d:DocumentProjection,chosen:DraftChoice):{plan:DraftPlan}|{problem:string}{
  const c=choiceChanges(d,chosen);
  if(!(c.factsAdded||c.factsRemoved||c.quotesAdded||c.quotesRemoved))return {problem:'Nothing has changed yet. Add or remove a figure or a quote first.'};
  const {facts,quotes}=draftChoices(d),saved=savedChoice(d),byKey=new Map(facts.map(f=>[f.key,f])),quoteByKey=new Map(quotes.map(q=>[q.key,q]));
  const selected=ordered(chosen.facts,saved.facts,[...byKey.keys()]).flatMap(k=>byKey.get(k)??[]);
  if(!selected.length)return {problem:'Keep at least one figure in the document.'};
  const plan=(rows:FactChoice[]):DraftPlan=>({citations:rows.map(({sourceId,fact})=>({sourceId,factId:fact.id,unit:fact.unit,currency:fact.currency})),
    quotes:ordered(chosen.quotes,saved.quotes,[...quoteByKey.keys()]).flatMap(k=>{const q=quoteByKey.get(k);return q?[{sourceId:q.sourceId,paragraphId:q.paragraph.id}]:[];})});
  const fits=(p:DraftPlan)=>p.citations.length>0&&p.citations.length<=MAX_CITATIONS&&p.quotes.length<=MAX_QUOTES&&new TextEncoder().encode(JSON.stringify(p)).length<=MAX_BYTES;
  // The service adds critical and missing figures by itself, so a long list can leave them out, unless a replacement paragraph cites them.
  const replaced=replacementKeys(d);
  for(const candidate of [plan(selected),plan(selected.filter(f=>f.kept===null||replaced.has(f.key)))])if(fits(candidate))return {plan:candidate};
  return {problem:'This is more than the service accepts in one correction. Choose fewer figures or quotes.'};
}

/** The new record must be a revision of the document on the page, with its sources and exactly the chosen entries. */
export function checkCorrection(saved:{digest:string},next:DocumentProjection,previous:DocumentProjection,chosen:DraftChoice){
  const now=savedChoice(next),same=(a:string[],b:string[])=>canonical([...a].sort())===canonical([...b].sort());
  if(next.id===previous.id||next.digest!==saved.digest||next.parentDraftId!==previous.id||next.capability!==previous.capability||canonical(next.context)!==canonical(previous.context)||
    !same(now.facts,chosen.facts)||!same(now.quotes,chosen.quotes))throw new DocumentError(502,'document_correction_mismatch');
}
/** The answer to a save was lost or unreadable: the service may hold the new revision. */
export const correctionUncertain=(error:unknown)=>!(error instanceof DocumentError)||[0,502,504].includes(error.status);
export const unconfirmedCorrection='The last save was not confirmed, so the service may already hold the new revision. A download of this version names every newer revision. Saving again can store a second one.';
