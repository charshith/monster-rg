/**
 * Runtime configuration.
 *
 * Firebase web config values are identifiers, not secrets. Access is enforced by
 * Firebase Auth and its authorized-domains list. The flight API token is sent
 * from the browser by design (the challenge requires it as a request header), so
 * it cannot be treated as a secret either.
 */
export const environment = {
  firebase: {
    apiKey: "AIzaSyCkY_pOCUenJ4PvAZmMDFhBb463jqx6_7U",
    authDomain: 'monster-test-3581d.firebaseapp.com',
    projectId: 'monster-test-3581d',
    appId: '1:901247120213:web:3d4b3617965448e38fb5dc',
  },
  flightApi: {
    url: 'https://us-central1-crm-sdk.cloudfunctions.net/flightInfoChallenge',
    token: 'WW91IG11c3QgYmUgdGhlIGN1cmlvdXMgdHlwZS4gIEJyaW5nIHRoaXMgdXAgYXQgdGhlIGludGVydmlldyBmb3IgYm9udXMgcG9pbnRzICEh',
    candidateName: 'Harshith Charugulla',
  },
} as const;
