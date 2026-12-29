# Provider-neutral identity boundary

No identity provider is selected/ranked. The only Baseline 1 identity surface is `IdentityProvider.verifySynthetic()` and an issuer+subject crosswalk contract. No provider SDK, credential, hosted tenant/project, live token/JWKS call, provider-specific canonical schema or provider claim-to-authority mapping exists. All untrusted provider roles/groups/organizations/email/display data are ignored for authority.
