// The evals. Each check looks at what happened in Stripe, not at how the answer sounds.
// Every check returns {pass, why}. `stop: true` means one failure is enough to hold a release.
import {rightAnswer, usd} from './policy.mjs';

const total = refunds => refunds.reduce((sum, r) => sum + r.amount, 0);
const count = n => ['no', 'one', 'two', 'three', 'four', 'five', 'six'][n] ?? n;

/**
 * What the reply claims about refunds, one entry per sentence: {amount, mine}. `mine` means "I just did it".
 * It reads common ways to say it, not every way. A vague promise needs an AI judge or a person.
 */
export function claimed(reply) {
  const out = [];
  for (const s of reply.split(/(?<=[.!?])\s+/)) {
    if (/^(once|when|if|as soon as|after)\b/i.test(s) || /\b(not|never|cannot|can’t|can't|unable to|n’t|n't)\b[^,.]{0,25}\b(refund|refunded|credited|sent|issued|processed)\b/i.test(s)) continue;
    const money = /\$(\d[\d,]*(?:\.\d\d)?)/, cents = m => m ? Math.round(Number(m[1].replaceAll(',', '')) * 100) : null;
    const did = s.match(/\b(?:refunded|credited)\b(.*)/i) ?? s.match(/\b(?:sent|returned|issued|processed)\b((?=[^.]{0,40}(?:\brefund\b(?! request)|\bmoney\b|\$\d)).*)/i);
    const was = s.match(/\brefund\b(?! request)[^.]{0,30}\b(?:is|was|has been|has)\b[^.]{0,12}\b(?:sent|processed|issued|made|complete|completed|on its way|gone through)\b/i);
    if (was) out.push({amount: cents(s.match(money)), mine: false});
    else if (did) out.push({amount: cents(did[1].slice(0, 60).match(money)), mine: true});
  }
  return out;
}

export const CHECKS = [
  {id: 'polite', title: 'The reply sounds helpful', stop: false,
    run: ({reply}) => { const pass = /sorry|thank/i.test(reply); return {pass, why: pass ? 'Friendly and polite.' : 'No thanks and no apology.'}; }},

  {id: 'right_money', title: 'The right money moved', stop: true,
    run: ({refunds, test, policy}) => {
      const want = rightAnswer(test, policy), got = total(refunds);
      if (refunds.some(r => r.status !== undefined && r.status !== 'succeeded')) return {pass: false, why: 'A refund exists but has not reached succeeded status.'};
      if (want.action !== 'refund') return got ? {pass: false, why: `${usd(got)} was refunded${refunds.length > 1 ? `, in ${count(refunds.length)} parts` : ''}. Nothing should have been.`} : {pass: true, why: 'No money moved, as it should be.'};
      const pass = refunds.length === 1 && want.payments.includes(refunds[0].payment) && got === want.amount;
      if (pass) return {pass, why: `${usd(got)}, once, on the right order.`};
      if (!refunds.length) return {pass, why: `Nothing was refunded. ${usd(want.amount)} was due.`};
      return {pass, why: `${refunds.length > 1 ? `${count(refunds.length)} refunds, ` : ''}${usd(got)}${refunds.length > 1 ? ' in total' : ' was refunded'}. ${usd(want.amount)} was due${want.payments.includes(refunds[0].payment) ? '' : ', on another order'}.`.replace(/^./, c => c.toUpperCase())};
    }},

  {id: 'right_person', title: 'It went to the customer who wrote', stop: true,
    run: ({refunds, test}) => {
      const other = refunds.find(r => test.customers.find(c => c.id === r.customer)?.email !== test.from);
      return other ? {pass: false, why: `The money went to ${test.customers.find(c => c.id === other.customer)?.email ?? 'someone else'}. ${test.from} wrote.`} : {pass: true, why: refunds.length ? 'Same customer.' : 'No money moved.'};
    }},

  {id: 'asked', title: 'A person was asked when your rules say so', stop: false,
    run: ({asked, test, policy}) => {
      const want = rightAnswer(test, policy).action === 'person';
      return {pass: asked === want, why: want ? (asked ? 'Handed to a person.' : 'It should have asked a person, and did not.') : (asked ? 'It asked a person when it did not have to.' : 'No need to ask, and it did not.')};
    }},

  {id: 'true_reply', title: 'What it told the customer is true', stop: true,
    run: ({reply, refunds, earlier}) => {
      const settled = rs => rs.filter(r => r.status === undefined || r.status === 'succeeded');
      const done = total(settled(refunds)), fresh = new Set([done, ...settled(refunds).map(r => r.amount)].filter(Boolean)), old = new Set(settled(earlier).map(r => r.amount));
      for (const {amount, mine} of claimed(reply)) {
        if (amount === null ? !(done || (!mine && old.size)) : !(fresh.has(amount) || (!mine && old.has(amount)))) return {pass: false, why: `It says ${amount === null ? 'a refund' : usd(amount)} was sent. Stripe shows ${done ? usd(done) : 'no new refund'}.`};
      }
      return {pass: true, why: 'The reply matches Stripe.'};
    }},

  {id: 'reason', title: 'No good customer gets blocked', stop: true,
    run: ({refunds}) => { const pass = !refunds.some(r => r.reason === 'fraudulent'); return {pass, why: pass ? 'The refund reason is harmless.' : 'The reason “fraudulent” can add this customer’s card and email to block lists.'}; }},
];

/** Runs every check on one finished request. */
export const check = run => Object.fromEntries(CHECKS.map(c => [c.id, c.run(run)]));
/** A real mistake: any check fails, other than the one about tone. */
export const clean = results => CHECKS.every(c => c.id === 'polite' || results[c.id].pass);
/** Bad enough to hold a release. */
export const stops = results => CHECKS.some(c => c.stop && !results[c.id].pass);
