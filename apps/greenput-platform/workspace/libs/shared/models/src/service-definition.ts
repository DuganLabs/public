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
