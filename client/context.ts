import type { OpinionChange } from './score';
import type { Basis, Candidate, Comparison, Criterion, Member, Rates } from './api';

// What every part of the board needs. The comparison holds all candidates, archived ones too.
export type BoardProps = {
  trip: string;
  comparison: Comparison;
  // Whose scores count, and everyone in the trip.
  members: Member[];
  everyone: Member[];
  me: number;
  canEdit: boolean;
  rates: Rates;
  // How prices are shown to whoever is looking, or null for each as it was typed.
  basis: Basis | null;
  onBasis: (basis: Basis) => void;
  // `part` is what to change, by the names the form has for its parts; without one, all of it.
  onEdit: (candidate: Candidate, part?: string) => void;
  // Opens the comparison, at one of its criteria if there is one to change.
  onSettings: (criterion?: Criterion) => void;
  onSelect: (candidate: Candidate) => void;
  onOpinion: (candidate: Candidate, change: OpinionChange) => Promise<boolean>;
};
