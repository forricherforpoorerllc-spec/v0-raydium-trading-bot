/** Release controls. All flags stay false until verified ownership, legal/privacy text,
 * support contact, production billing and owner authorization are approved.
 * Do not enable from a preview CI run. */
export const MARKETING_PUBLICATION_APPROVED: boolean = false
export const LEGAL_AND_PRIVACY_APPROVED: boolean = false
export const PUBLIC_SUPPORT_CONTACT_APPROVED: boolean = false

/** Global gate used consistently by canonical indexing, sitemap and robots. */
export const MARKETING_SEARCH_RELEASE_READY: boolean =
  MARKETING_PUBLICATION_APPROVED &&
  LEGAL_AND_PRIVACY_APPROVED &&
  PUBLIC_SUPPORT_CONTACT_APPROVED
