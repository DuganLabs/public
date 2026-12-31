// Only called after authentication. Links never establish access.
export const PORTFOLIO_LINK = { href: '/pm', icon: 'layers', title: 'PM Boards', text: 'All app boards, open work and epics' };
export const SCORECARD_LINK = { href: '/scorecard', icon: 'trend', title: 'Email scorecard', text: 'GreenPut email subscriptions and acceptance checks' };
export function ownerViews({ url, who }) {
  if (url.origin !== 'https://private.duganlabs.com') return [];
  return [{href:'/',title:'Hub'},PORTFOLIO_LINK,
    ...(who?.role==='owner' ? [{href:'/pm/ei',title:'Experience Intelligence'}] : []),
    SCORECARD_LINK];
}
