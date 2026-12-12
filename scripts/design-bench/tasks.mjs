/** Fixed prompts shared by labeled runs; no external asset dependencies. */
const TASK_ROWS = [
  ['product-card', 'product card', 640, 720, 'Design a premium product card for the Arc wireless headphones, $249, rated 4.8 from 128 reviews. Include a product illustration, color selection and Add to bag action.'],
  ['login-form', 'login form', 1440, 1000, 'Design a sign-in screen for Northstar project management. Include email, password, Google sign-in, recovery link and a branded supporting panel.'],
  ['signup', 'signup', 1440, 1000, 'Design an account creation screen for Forma, a creative collaboration service. Include name, work email, password, terms and a clear primary action.'],
  ['landing-hero', 'landing hero', 1440, 1000, 'Design the landing hero for Orbit, a team planning tool. Include navigation, a distinctive headline, supporting copy, primary CTA and a convincing product preview.'],
  ['saas-dashboard', 'SaaS dashboard', 1440, 1000, 'Design the Northstar workspace dashboard with sidebar navigation, four business KPIs, a revenue chart, recent activity and current projects with realistic owners and dates.'],
  ['analytics-dashboard', 'analytics dashboard', 1440, 1000, 'Design an analytics dashboard for Meridian Commerce with date filters, revenue and conversion metrics, a trend chart, acquisition channels and top products.'],
  ['settings-page', 'settings page', 1440, 1000, 'Design workspace settings for Acme Studio with section navigation, profile and organization fields, notification preferences, billing summary and save action.'],
  ['pricing-table', 'pricing table', 1440, 1000, 'Design pricing for Relay: Starter $12, Pro $29 and Business $79 per seat/month. Include billing toggle, meaningful feature differences and an emphasized recommended plan.'],
  ['mobile-home', 'mobile home', 390, 844, 'Design a mobile home screen for a personal finance app called Pocket. Show balance, weekly spending chart, recent transactions with merchant names and bottom navigation.'],
  ['mobile-onboarding', 'mobile onboarding', 390, 844, 'Design an onboarding screen for Trail, a hiking app. Include a simple original landscape illustration, concise benefits, progress indicator and Get started action.'],
  ['mobile-profile', 'mobile profile', 390, 844, 'Design the mobile profile of Maya Chen in a fitness app. Include avatar initials, weekly progress, activity statistics, achievements and account actions.'],
  ['checkout-form', 'checkout form', 1440, 1000, 'Design checkout for an everyday goods shop: shipping address, payment fields, order summary for two products, shipping costs, total and Place order action.'],
  ['email-newsletter', 'email newsletter', 720, 1200, 'Design Fieldnotes weekly email newsletter with masthead, issue number and date, a featured design story, two shorter articles and a restrained subscription footer.'],
  ['blog-article', 'blog article', 1440, 1200, 'Design an editorial article titled The quiet craft of better software, by Elena Park, October 14 2026. Include publication navigation, deck, reading time, pull quote and readable article excerpts.'],
  ['empty-state', 'empty state', 960, 720, 'Design the first-use empty state for a project library in Assemble. Include app navigation, a purposeful original illustration, helpful explanation, Create project and sample project actions.'],
  ['notification-panel', 'notification panel', 640, 900, 'Design an inbox notification panel with All and Unread tabs, grouped dated notifications, avatar initials, meaningful status indicators and Mark all read action. Use realistic collaborators and events.'],
  ['file-upload-modal', 'file upload modal', 960, 720, 'Design a file upload dialog on a muted app backdrop. Include drag-and-drop area, file restrictions, three files with distinct upload states, progress and cancel/done actions.'],
  ['kanban-board', 'kanban board', 1440, 1000, 'Design a product team kanban board for the October release, with sidebar, filters, four workflow columns, realistic tasks, priorities, due dates and assignee initials.'],
  ['chat-app-screen', 'chat app screen', 1440, 1000, 'Design a team chat screen for Acme Studio with workspace and channel navigation, a Design reviews conversation with realistic messages, a shared link preview and composer.'],
  ['music-player', 'music player', 390, 844, 'Design a mobile music player showing Midnight Drive by Luna Park. Include original abstract album artwork, playback progress, transport controls, device selector and a compact Up next queue.'],
  ['saas-landing', 'long-form SaaS landing', 1440, 2200, 'Design a complete landing page for Clearpath, a customer support platform. Include navigation, a hero promising Resolve more, stay human with Start free trial and a product inbox preview, customer logos for Atlas, Loomhouse and Finch, three feature sections for shared inbox, automation and insights, a testimonial from Priya Shah at Finch citing 42% faster replies, and a final trial CTA with footer.'],
  ['hospitality-landing', 'restaurant landing', 1440, 1400, 'Design the landing page for Juniper House, a seasonal restaurant and boutique inn in Sonoma. Include navigation, a warm illustrated dining hero, Reserve a table CTA, a seasonal menu with Roasted squash $24 and Steelhead trout $38, three guest suites from $280 per night, opening hours Thursday–Sunday 5–10pm, address 18 Grove Lane and a booking footer.'],
  ['meditation-home', 'meditation app home', 390, 844, 'Design the mobile home of Stillwater meditation for Alex. Include a morning greeting, a 7-day streak, a featured 10-minute Morning clarity session with teacher Naomi Reed, a daily breathing exercise, Sleep and Focus categories, and bottom navigation for Today, Explore and Profile.'],
  ['food-menu', 'food delivery restaurant menu', 390, 844, 'Design the mobile restaurant menu for Basil & Bowl in the Dashbite delivery app. Show a back action, restaurant illustration, rating 4.8 (240 reviews), 20–30 minute delivery and $1.99 fee, category tabs, menu rows for Miso salmon bowl $16, Crispy tofu bowl $13 and Ginger greens $9 with descriptions and add buttons, plus a cart summary for 2 items at $29.'],
  ['travel-results', 'travel booking search results', 390, 844, 'Design mobile hotel search results for Roamly: Lisbon, June 12–15, 2 adults. Include editable search summary, filter and sort controls, 128 stays found, hotel cards for Casa Aurora $145/night rated 9.2, Bairro Loft $118/night rated 8.8 and Tejo House $172/night rated 9.5 with neighborhood, amenities and original property illustrations, plus a map action.'],
  ['crypto-portfolio', 'crypto portfolio dashboard', 1440, 1000, 'Design the Coinhaven portfolio dashboard with sidebar, portfolio value $84,320.50 and daily gain $2,145.20 (+2.61%), a value history chart with time filters, allocation visualization, holdings table for BTC, ETH, SOL and USDC with quantities and returns, recent trades, and Buy and Transfer actions.'],
  ['people-directory', 'HR people directory', 1440, 1000, 'Design the people directory for Grove HR at Cedar Labs. Include sidebar, People heading with 128 employees and Add employee action, search and department/location/status filters, and a polished table with names, initials, roles, departments, locations, start dates and status. Include Maya Chen in Design, Omar Ali in Engineering, Elena Park in Marketing and five more realistic colleagues, selection controls and pagination.'],
  ['portfolio-home', 'portfolio homepage', 1440, 1200, 'Design the portfolio homepage of independent brand and digital designer Nora Ellis in Copenhagen. Include compact navigation, an expressive introduction, availability for spring 2027, selected case studies for Aster skincare identity, Mono architecture website and Drift audio packaging with original graphic previews, a short approach statement, and a contact footer with hello@noraellis.studio.'],
  ['conference-page', 'conference event page', 1440, 1400, 'Design the event page for Form & Future 2027, a design conference in Amsterdam on May 20–21 at Westergas. Include navigation, a bold hero and Get tickets CTA, early bird price €249, speaker cards for Leah Kim on creative systems, Mateo Ruiz on typography and Aisha Cole on accessible products, a two-day agenda preview with times, venue details, sponsor wordmarks and a closing ticket CTA.'],
  ['form-wizard', 'multi-step form wizard', 1440, 1000, 'Design step 2 of 4 in the Launchpad workspace setup wizard for a new customer. Show progress for Company, Team, Preferences and Review, a Team details form with workspace name Cedar Studio, team size 11–25, department selection and three invite-by-email rows with role selectors, an invitation preview panel, Back and Continue actions, and a Save and finish later link.'],
];

/** The high-end evaluation is gated on the served model: only a run confirmed
 * as gpt-6.3-astra counts (see run.mjs `counts`). Its revision phase is a
 * targeted edit followed by an undo round-trip check. */
/** One bounded 6.3 pilot: the exact brief is preserved here and is the same
 * text handed to the experiment worker for its paired replay. */
const KEYBOARD_EDITORIAL = {
  id: 'keyboard-editorial',
  kind: 'editorial mechanical keyboard landing',
  frame: { w: 1920, h: 1800 },
  requiresModel: 'gpt-6.3-astra',
  prompt: 'Design a high-end editorial product landing page for 「墨轴 MOZHOU」, a hand-finished Chinese mechanical keyboard studio in Suzhou, for its 68-key gasket-mount board 「山影 SHANYING」 priced ¥1,680. Art direction: restrained editorial luxury, warm rice-paper background, oversized Chinese serif display type, one deep ink accent, thin rules and generous margins. The keyboard must be an original vector illustration built from editable shapes and paths (case, 68-key cluster, switches, brass weight, coiled cable), never an external image. All copy in Simplified Chinese. Include: a slim masthead with wordmark 墨轴 / MOZHOU, 产品系列 and 购物袋; an oversized hero headline 山影 with a short deck and a quiet text link; the keyboard illustration with a caption and three spec ticks (68 键 / Gasket 结构 / 黄铜配重); a numbered editorial section 关于轴体 about the linear switch with a pull quote from the designer; a materials strip; a purchase panel with price ¥1,680, finish selector (墨黑 / 宣纸白), quantity and one primary CTA 加入购物袋; a press quote row from 《键盘工艺》 and 《界面》; and a footer with studio address 苏州市平江路 88 号 and opening hours 周二至周日 11:00–19:00. Beside the 1440px desktop page include a compact 390px mobile version of the same page with the same content reflowed into one column and a sticky purchase bar. Use Auto Layout so sections reflow, editable text and vector shapes only, and give every frame a meaningful name.',
};

const EDITORIAL_LANDING = {
  id: 'editorial-landing',
  kind: 'editorial product landing',
  frame: { w: 1920, h: 1800 },
  requiresModel: 'gpt-6.3-astra',
  prompt: 'Design a high-end editorial product landing page for Aperture, a handmade 35mm film camera from a small Copenhagen studio, priced €1,480. Art direction: gallery-like restraint, oversized serif display type on warm paper, an asymmetric editorial grid, one deep ink accent and generous margins. The camera must be an original vector illustration built from editable shapes and paths (body, lens rings, viewfinder, film window), never an external image. Include a slim masthead with wordmark, collection and cart; an oversized hero headline with a short deck and a quiet text link; the camera illustration with a caption and three spec ticks; a numbered editorial section about the lens with a pull quote from the designer; a materials strip; a purchase panel with price, finish selector, quantity and one primary CTA; a press quote row; and a footer with studio address and opening hours. Beside the 1440px desktop page include a compact 390px mobile version of the same page with the same content reflowed into one column and a sticky purchase bar. Use Auto Layout so sections reflow, editable text and vector shapes only, and give every frame a meaningful name.',
  revision: {
    prompt: 'Revise only the primary purchase call to action: change its label to \'Reserve a table\' in both the desktop and mobile purchase panels. Keep every other node\'s position, size, color, text and hierarchy unchanged.',
    expect: { addedText: 'Reserve a table' },
    maxUndo: 30,
  },
};

export const DESIGN_BENCH_TASKS = [
  ...TASK_ROWS.map(([id, kind, w, h, prompt]) => ({ id, kind, prompt, frame: { w, h } })),
  KEYBOARD_EDITORIAL,
  EDITORIAL_LANDING,
];
export const TASKS = DESIGN_BENCH_TASKS;
export default DESIGN_BENCH_TASKS;
