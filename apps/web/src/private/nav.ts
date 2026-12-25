/** What to do when, and where a figure comes from: for the people the owner invites. */
export const GUIDE_LINK = { label: 'Guide', to: '/guide', href: '/guide' } as const;
/** The portion of investor relations: what is due with the clients, and all that is kept of them. */
export const RELATIONS_LINK = {
  label: 'Investor relations',
  to: '/investor-relations',
  href: '/investor-relations',
} as const;
/** How investor relations collects what it knows of its clients; that page and the guide lead to it. */
export const INVESTORS_LINK = {
  label: 'Client details from mail and files',
  to: '/guide/investor-relations',
  href: '/guide/investor-relations',
} as const;
/** The logos of sponsors and companies (decision 0044); Records and the page of the team lead to it. */
export const LOGOS_LINK = { label: 'Logos', to: '/data/logos', href: '/data/logos' } as const;
/** Saved versions, who has access, and what they did. */
export const TEAM_LINK = { label: 'Versions and team', to: '/team', href: '/team' } as const;

/** The pages only the private portal has (decision 0041). */
export const PRIVATE_LINKS = [RELATIONS_LINK, GUIDE_LINK, TEAM_LINK] as const;
/** Those about the portal itself, a group of its menu; investor relations stands with the areas. */
export const PORTAL_LINKS = [GUIDE_LINK, TEAM_LINK] as const;
