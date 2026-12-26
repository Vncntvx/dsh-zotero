import { randomUUID } from 'node:crypto';
import { abortError } from '../abort-error.js';
import { ZoteroError, ZOTERO_QUESTION_BUSY, ZOTERO_QUESTION_FAILED, ZOTERO_QUESTION_INVALID_ANSWER, ZOTERO_QUESTION_TIMEOUT, ZOTERO_QUESTION_UNAVAILABLE, } from '../errors.js';
import { asRecord } from '../json.js';
import { raceWithSignal } from '../race-signal.js';
export const QUESTION_PAGE_SIZE = 5;
const QUESTION_TIMEOUT_MS = 5 * 60_000;
const SKIP = 'Leave unresolved';
const NEXT = 'Next candidate page';
const PREVIOUS = 'Previous candidate page';
function badAnswer() {
    throw new ZoteroError('The answer must use exactly one choice from its own question.', ZOTERO_QUESTION_INVALID_ANSWER);
}
export function createQuestionRunner(ctx) {
    const lifetime = new AbortController();
    const active = new Set();
    return {
        dispose: () => lifetime.abort(),
        async run(exec, execute) {
            const agent = exec.agent;
            if (!agent ||
                agent.session.header.origin === 'subagent' ||
                (agent.session.header.delegationDepth ?? 0) > 0)
                throw new ZoteroError('A live root session must make this choice. Return the unresolved target to the root session.', ZOTERO_QUESTION_UNAVAILABLE);
            const session = agent.session.header.id;
            if (active.has(session))
                throw new ZoteroError('This session already has an active Zotero selection.', ZOTERO_QUESTION_BUSY);
            const signal = AbortSignal.any([exec.signal, lifetime.signal]);
            if (signal.aborted)
                throw abortError(signal);
            active.add(session);
            try {
                return await execute((questions) => askChoices(ctx, agent, questions, signal), signal);
            }
            finally {
                active.delete(session);
            }
        },
    };
}
async function askChoices(ctx, agent, questions, signal) {
    const service = ctx.get('userQuestions');
    if (!service)
        throw new ZoteroError('This host has no structured question service.', ZOTERO_QUESTION_UNAVAILABLE);
    const pages = questions.map(() => 0);
    const settled = new Map();
    while (settled.size < questions.length) {
        if (signal.aborted)
            throw abortError(signal);
        const batch = questions.flatMap((question, index) => {
            if (settled.has(index))
                return [];
            const page = pages[index];
            const start = page * QUESTION_PAGE_SIZE;
            const choices = question.choices.slice(start, start + QUESTION_PAGE_SIZE);
            const labels = new Map(choices.map((choice, at) => [`${start + at + 1}. ${choice.title} — choose`, choice.value]));
            const options = [...labels].map(([label], at) => ({
                label,
                description: choices[at].description,
            }));
            const previous = page > 0;
            const next = start + choices.length < question.choices.length;
            if (previous)
                options.push({ label: PREVIOUS });
            if (next)
                options.push({ label: NEXT });
            options.push({ label: SKIP });
            const total = question.choices.length;
            const counts = total === 0
                ? 'No candidates'
                : `Candidates ${start + 1}–${start + choices.length} of ${total}`;
            const help = question.allowRefinement
                ? '\nOther: enter one DOI:, Title:, Authors: (semicolon-separated), Year: or Venue: field per line.'
                : '';
            return [
                {
                    index,
                    question,
                    labels,
                    previous,
                    next,
                    request: {
                        id: randomUUID(),
                        question: `${question.title}\n${counts}.${help}`,
                        options,
                    },
                },
            ];
        });
        let response;
        try {
            response = await raceWithSignal(service.ask({
                agent,
                signal,
                timeoutMs: QUESTION_TIMEOUT_MS,
                questions: batch.map(({ request }) => request),
            }), signal);
        }
        catch (error) {
            const code = asRecord(error)?.code;
            if (signal.aborted || code === 'ASK_ABORTED')
                throw abortError(signal, error);
            if (code === 'ASK_CANCELLED') {
                for (const { index } of batch)
                    settled.set(index, { kind: 'cancelled' });
                break;
            }
            if (code === 'NO_PROVIDER' || code === 'CALLER_NOT_LIVE' || code === 'DELEGATED_CALLER')
                throw new ZoteroError('No structured answerer can answer for this session. Connect a Web or SDK answerer.', ZOTERO_QUESTION_UNAVAILABLE, { cause: error });
            if (code === 'ASK_TIMED_OUT')
                throw new ZoteroError('The structured question expired.', ZOTERO_QUESTION_TIMEOUT, {
                    cause: error,
                });
            if (code === 'BAD_ANSWER')
                badAnswer();
            throw new ZoteroError('The structured answerer failed.', ZOTERO_QUESTION_FAILED, {
                cause: error,
            });
        }
        if (signal.aborted)
            throw abortError(signal);
        if (!Array.isArray(response?.answers) || response.answers.length !== batch.length)
            badAnswer();
        const answers = new Map(response.answers.map((answer) => [answer?.id, answer]));
        if (answers.size !== batch.length)
            badAnswer();
        for (const entry of batch) {
            const answer = answers.get(entry.request.id);
            if (!answer || !Array.isArray(answer.selected) || answer.selected.length > 1)
                badAnswer();
            if (answer.custom !== undefined) {
                if (!entry.question.allowRefinement ||
                    answer.selected.length !== 0 ||
                    typeof answer.custom !== 'string' ||
                    !answer.custom.trim())
                    badAnswer();
                settled.set(entry.index, { kind: 'refine', text: answer.custom });
                continue;
            }
            const label = answer.selected[0];
            if (answer.selected.length !== 0 && typeof label !== 'string')
                badAnswer();
            if (label === undefined || label === SKIP)
                settled.set(entry.index, { kind: 'skipped' });
            else if (label === NEXT && entry.next)
                pages[entry.index]++;
            else if (label === PREVIOUS && entry.previous)
                pages[entry.index]--;
            else if (entry.labels.has(label))
                settled.set(entry.index, { kind: 'choice', value: entry.labels.get(label) });
            else
                badAnswer();
        }
    }
    return questions.map((_, index) => settled.get(index));
}
//# sourceMappingURL=ambiguity-questions.js.map