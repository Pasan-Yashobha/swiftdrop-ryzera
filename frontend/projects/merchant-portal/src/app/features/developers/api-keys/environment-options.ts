import { CredentialEnvironment } from '../../../core/models/credential.model';

export interface EnvironmentOption {
  value: CredentialEnvironment;
  title: string;
  text: string;
}

/** The two environments as radio cards, test first: it is the safe default while building. */
export const ENVIRONMENT_OPTIONS: readonly EnvironmentOption[] = [
  {
    value: 'TEST',
    title: 'Test',
    text: 'Practice orders. No rider collects them and no fee is charged.',
  },
  {
    value: 'LIVE',
    title: 'Live',
    text: 'Real deliveries. A rider collects every order you create.',
  },
];
