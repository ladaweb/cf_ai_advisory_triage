# Eval results

## Before and after

The first run exposed a miss: the model extracted `express.js`, so an affected
service was reported as "no matching services". npm `.js` alias resolution was
added **after, and because of, that result**, so the new verdict score is not an
independent measure on this set.

| Measure                                  | Original | After alias fix |
| ---------------------------------------- | -------- | --------------- |
| Package extracted correctly              | 5/6      | 5/6             |
| Ecosystem extracted correctly            | 6/6      | 6/6             |
| Affected ranges extracted exactly        | 1/6      | 2/6             |
| Verdicts correct                         | 5/6      | 6/6             |
| Expected "unknown" reported as unknown   | 2/2      | 2/2             |
| Services wrongly cleared as not affected | 0        | 0               |

The range change (1/6 to 2/6) is not from the fix: no prompt or extraction code
changed, and the model's output differs between runs (here, requests).

The express verdict is right despite a bad range. This run extracted
`+4.19.2`, which semver reads as "any version", so any express version would have
been reported affected.

Everything below is the latest run.

Run 2026-12-04, model `@cf/meta/llama-3.3-70b-instruct-fp8-fast`, one run per advisory. Advisory text and ranges are from OSV. Written by `npm run evals`.

| Measure | Result |
| --- | --- |
| Package extracted correctly | 5/6 |
| Ecosystem extracted correctly | 6/6 |
| Affected ranges extracted exactly | 2/6 |
| Verdicts correct | 6/6 |
| Expected "unknown" reported as unknown | 2/2 |
| Services wrongly cleared as not affected | 0 |

| Advisory | Package | Ranges | Service | Expected | Got | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| express (GHSA-rv95-896h-c2vc) | NO | NO | checkout-api | affected | affected | pass |
| flask (GHSA-m2qf-hxjv-5gpq) | yes | NO | notification-hub | unknown | unknown | pass |
| minimist (GHSA-vh95-rmgr-6w4m) | yes | NO | (case) | no_matching_services | no_matching_services | pass |
| pillow (GHSA-3f63-hfp8-52jq) | yes | NO | image-resizer | affected | affected | pass |
| pyyaml (GHSA-8q59-q68h-6hv4) | yes | yes | report-worker | not_affected | not_affected | pass |
| requests (GHSA-9wx4-h78v-vm56) | yes | yes | report-worker | unknown | unknown | pass |

## Detail

### express (GHSA-rv95-896h-c2vc)

- Expected ranges (from OSV): `<4.19.2` ; `>=5.0.0-alpha.1 <5.0.0-beta.3`
- Extracted: `npm` `express.js`, ranges `+4.19.2` ; `<5.0.0-beta.3`
- Unverified fields: none
- checkout-api: Version 4.17.1 is in the affected range "+4.19.2". Fixed in 4.19.2.

### flask (GHSA-m2qf-hxjv-5gpq)

- Expected ranges (from OSV): `>=2.3.0,<2.3.2` ; `<2.2.5`
- Extracted: `PyPI` `flask`, ranges `(none)`
- Unverified fields: affectedRanges, ecosystem
- notification-hub: Can't decide: version is empty; the advisory has no usable range.

### minimist (GHSA-vh95-rmgr-6w4m)

- Expected ranges (from OSV): `<0.2.1` ; `>=1.0.0 <1.2.3`
- Extracted: `npm` `minimist`, ranges `<0.2.1` ; `<1.2.3`
- Unverified fields: cveId, ecosystem
- No service in the inventory lists this package. The inventory may be incomplete, so this does not show that no service is affected.

### pillow (GHSA-3f63-hfp8-52jq)

- Expected ranges (from OSV): `<10.2.0`
- Extracted: `PyPI` `pillow`, ranges `<=10.1.0`
- Unverified fields: ecosystem
- image-resizer: Version 9.5.0 is in the affected range "<=10.1.0".

### pyyaml (GHSA-8q59-q68h-6hv4)

- Expected ranges (from OSV): `<5.4`
- Extracted: `PyPI` `pyyaml`, ranges `<5.4`
- Unverified fields: none
- report-worker: Version 6.0.1 is outside every affected range. Fixed in 5.4.

### requests (GHSA-9wx4-h78v-vm56)

- Expected ranges (from OSV): `<2.32.0`
- Extracted: `PyPI` `requests`, ranges `<2.32.0`
- Unverified fields: ecosystem
- report-worker: Can't decide: last_seen is older than 30 days (2026-09-05T18:53:42.966Z).
