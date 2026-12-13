'use client';

import { useRef, useState, useCallback } from 'react';
import { TomeAnswerVerificationAPI, VerifyAnswerResponse } from '@/api/TomeAnswerVerificationAPI';
import { toVerificationOutcome } from '@/utils/aiVerify';

/** The live phase of an AI answer-verification flow; null means no verification is in progress (the ResultSheet is shown). */
export type VerifyPhase = 'loading' | 'valid' | 'invalid' | null;

export interface VerifyArgs {
    exerciseId: string;     // The translation exercise being verified.
    userAnswer: string;     // The learner's raw typed translation.
    sessionId: string;      // The practice session id or module-test attempt id the exercise belongs to.
    cefrLevel: string;      // The learner's CEFR level, e.g. "A1".
}

/** Performs the actual verification request. Defaults to F13 (exercise answers); Words Practice passes its F27 call. */
export type AnswerVerifier = (args: VerifyArgs, signal: AbortSignal) => Promise<VerifyAnswerResponse>;

const verifyExerciseAnswer: AnswerVerifier = (args, signal) => new TomeAnswerVerificationAPI().verifyAnswer({ ...args, signal });

export interface AnswerVerification {
    phase: VerifyPhase;             // Current verification phase driving which tray (or none) renders.
    explanation: string;           // AI explanation for either verdict: why it's not accepted, or a note on the expected phrasing when accepted.
    verify: (args: VerifyArgs) => void;  // Starts a verification; moves phase to 'loading' then 'valid'/'invalid'.
    cancel: () => void;            // Aborts an in-flight verification and returns to the ResultSheet (phase null).
    reset: () => void;             // Clears all verification state, used when advancing to the next exercise.
}

/**
 * Manages the "Check with AI" translation answer-verification flow used by both
 * Practice, the Module Test and the Level Test. Owns the loading → valid/invalid phase, the AI
 * explanation (for both verdicts), and an abort controller so a verification can be cancelled.
 *
 * On any failure (network error, 409 already-verified, 400 non-translation) the
 * flow silently returns to the ResultSheet so the learner can still continue —
 * the button is one-shot, so re-verification is not offered.
 *
 * @param {AnswerVerifier} [verifier] - How to call the backend; defaults to the exercise verification (F13).
 *
 * @returns {AnswerVerification} The verification state and its control functions.
 */
export function useAnswerVerification(verifier: AnswerVerifier = verifyExerciseAnswer): AnswerVerification {

    const verifierRef = useRef(verifier);
    verifierRef.current = verifier;

    const [phase, setPhase] = useState<VerifyPhase>(null);
    const [explanation, setExplanation] = useState('');
    const controllerRef = useRef<AbortController | null>(null);

    const verify = useCallback((args: VerifyArgs) => {

        const controller = new AbortController();
        controllerRef.current = controller;

        setExplanation('');
        setPhase('loading');

        verifierRef.current(args, controller.signal)
            .then(result => {
                if (controller.signal.aborted) return;
                const outcome = toVerificationOutcome(result);
                setExplanation(outcome.explanation);
                setPhase(outcome.phase);
            })
            .catch(() => {
                if (controller.signal.aborted) return;
                setPhase(null);
            });
    }, []);

    const cancel = useCallback(() => {
        controllerRef.current?.abort();
        controllerRef.current = null;
        setPhase(null);
    }, []);

    const reset = useCallback(() => {
        controllerRef.current?.abort();
        controllerRef.current = null;
        setExplanation('');
        setPhase(null);
    }, []);

    return { phase, explanation, verify, cancel, reset };
}
