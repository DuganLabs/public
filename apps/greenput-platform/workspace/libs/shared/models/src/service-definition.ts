export interface ServiceDefinition {
  slug: string;
  name: string;
  description: string;
  qualification: {
    question: string;
    why: string;
    qualifiesWhen: 'yes' | 'no';
  }[];
  hourlyRateCents: number;
  durationMinutes: number;
  spreadPercent: number;
}

/** A bounded entry subflow. Numbered branches can only reference later questions. */
export interface ServiceProposal {
  kind: 'service' | 'subflow' | 'branch' | 'question';
  baseVersionId: string;
  slug: string;
  name: string;
  questions: {
    ask: string;
    why: string;
    yes: 'continue' | 'review' | number;
    no: 'continue' | 'review' | number;
    fallback: 'review';
  }[];
}

export interface ServiceSubmission {
  id: string;
  revision: number;
  proposal: ServiceProposal;
  status:
    | 'submitted'
    | 'simulated'
    | 'approved'
    | 'declined'
    | 'published'
    | 'superseded'
    | 'rolled-back';
  fixtures: { answers: string[]; outcome: 'continue' | 'review' }[];
  submittedAt: string;
  decidedAt: string | null;
  version: number | null;
  releaseId: string | null;
  canRollback: boolean;
}
