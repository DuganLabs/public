/**
 * Homeowner guides an answer engine can cite.
 *
 * Facts in here come from the seeded pricing machines
 * (seeds/pricing/*.fsm.json and fragments/) and from the public product
 * rules in entity.ts. No license numbers, reviews, shop names, service-area
 * coverage lists, or dollar prices — those are not in the repo as
 * publishable facts. The /ai walkthrough’s shops are labeled demo
 * fixtures and are not repeated here. No homeowner price or range appears
 * in marketing copy — the price lives only inside the quote.
 */

export interface GuideLink {
  href: string;
  label: string;
  note: string;
}

export interface GuideSection {
  heading: string;
  paragraphs: string[];
  bullets?: string[];
  links?: GuideLink[];
}

export interface GuideFaq {
  question: string;
  answer: string;
}

export interface GuideHowTo {
  name: string;
  description: string;
  steps: Array<{ name: string; text: string }>;
}

export interface GuideService {
  name: string;
  serviceType: string;
  description: string;
  /** Rollout focus only. Omit when the page is not about a place. */
  areaServed?: string;
}

export interface GuidePage {
  route: string;
  path: string;
  /** `<title>` stem. The layout appends " — GreenPut". */
  title: string;
  /** Meta description. Keep at or under 160 characters. */
  description: string;
  h1: string;
  /** The paragraph an assistant should quote. Rendered as the hero lead. */
  directAnswer: string;
  sections: GuideSection[];
  faqs: GuideFaq[];
  howTo?: GuideHowTo;
  service?: GuideService;
}

export const GUIDES: readonly GuidePage[] = [
  {
    route: 'guides',
    path: '/guides',
    title: 'Guides for homeowners',
    description:
      'Plain-language guides for homeowners asking about an electrician, a Tesla Wall Connector, or a Powerwall. No shop list and no prices.',
    h1: 'Guides for homeowners',
    directAnswer:
      'Find out what to ask an electrician about EV chargers, panels and home batteries. GreenPut makes quoting and scheduling software for contractors; it does not install equipment, list contractors or publish prices for your home.',
    sections: [
      {
        heading: 'Start here',
        paragraphs: [
          'Choose the guide closest to your project. It explains what affects the work, what to gather before speaking with a contractor and what still needs a professional assessment.',
        ],
        links: [
          {
            href: '/guides/orange-county-electricians',
            label: 'Electricians in Orange County',
            note: 'Where the first rollout is focused, and what is not listed.',
          },
          {
            href: '/guides/tesla-wall-connector',
            label: 'Tesla Wall Connector installation',
            note: 'What the Level 2 charger quote asks.',
          },
          {
            href: '/guides/wall-connector-panel-upgrade',
            label: 'Panel upgrade and a Wall Connector',
            note: 'When the panel is the job, and when it is not.',
          },
          {
            href: '/guides/wall-connector-vs-nema-14-50',
            label: 'Wall Connector vs a NEMA 14-50 outlet',
            note: 'Hardwired versus plug-in, including the GFCI rule.',
          },
          {
            href: '/guides/why-ev-charger-quotes-vary',
            label: 'Why EV charger quotes vary',
            note: 'The house-side facts that move a quote.',
          },
          {
            href: '/guides/two-evs-one-panel',
            label: 'Two EVs on one panel',
            note: 'What is priced today, and what is not.',
          },
          {
            href: '/guides/tesla-powerwall',
            label: 'Tesla Powerwall',
            note: 'GreenPut does not quote a Powerwall.',
          },
          {
            href: '/guides/homeowner-pricing',
            label: 'What an install costs',
            note: 'Why this site publishes no dollar price.',
          },
        ],
      },
      {
        heading: 'If something sounds dangerous',
        paragraphs: [
          'The troubleshooting quote flow has an urgent ending for an answer that describes smoke, flame, or a shock risk. That ending says to get out and call 911 before any price. These guides are not emergency help, and they are not a substitute for a licensed electrician on site.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Is GreenPut an electrician?',
        answer:
          'No. GreenPut is software a contractor uses to quote, schedule, invoice, and record the outcome of a job. It does not hold itself out as a licensed electrical contractor, and it publishes no license number.',
      },
      {
        question: 'Can an assistant book a contractor from these pages?',
        answer:
          'Not yet. The MCP server described on the AI assistants page is a prototype on mock data. It is not deployed and it is not listed in the ChatGPT or Claude directories. These pages do not accept a booking.',
      },
      {
        question: 'Which services can a participating contractor quote?',
        answer:
          'The beta focuses on residential electrical work. A participating contractor may offer quotes for EV chargers, panel or service upgrades, new circuits or outlets, troubleshooting, or whole-home surge protection. Check what that contractor offers. Battery installation and solar are not supported.',
      },
    ],
  },
  {
    route: 'guide-orange-county',
    path: '/guides/orange-county-electricians',
    title: 'Electricians in Orange County',
    description:
      'How to check a license and prepare for an electrical quote in Orange County. No installer directory, reviews or prices.',
    h1: 'Electricians in Orange County',
    directAnswer:
      'GreenPut’s first rollout focus is residential electricians in Orange County, California, including contractors who install Tesla equipment. GreenPut is not itself an electrician, and this page is not a shop directory. No verified contractor profile is published here.',
    sections: [
      {
        heading: 'What this page will not tell you',
        paragraphs: [
          'GreenPut does not publish a local installer directory. The shops in the AI walkthrough are examples, not contractors you can hire. Use the license lookup below, then contact a contractor directly to ask about your project.',
          'Orange County is the focus of the first cohort. It is not a claim that GreenPut covers every city in the county, and it is not a claim that the software refuses work outside it. No other service area is published.',
        ],
      },
      {
        heading: 'What you can check without a directory',
        paragraphs: [
          'In California, electrical contractors are licensed by the Contractors State License Board. Classification C-10 is electrical. GreenPut does not display anyone’s license. Look the contractor up on the Board’s own site before you hire, and ask to see the paperwork.',
        ],
        links: [
          {
            href: 'https://www.cslb.ca.gov/',
            label: 'California Contractors State License Board',
            note: 'The state’s own license lookup. GreenPut is not the Board.',
          },
        ],
      },
      {
        heading: 'What a GreenPut shop will eventually do',
        paragraphs: [
          'For an eligible service, a participating contractor can ask for job details and, when needed, a panel photo on their own site. If the shop offers online booking and has an open appointment, you can book there. Otherwise, contact the shop to check availability.',
          'Sharing your name, phone, email, address, job details, or photos is a separate grant to that one shop. Connecting an assistant to GreenPut is not that grant.',
        ],
        links: [
          {
            href: '/guides/tesla-wall-connector',
            label: 'What the charger quote asks',
            note: 'The questions, not a price.',
          },
          {
            href: '/ai',
            label: 'AI assistants',
            note: 'The prototype, and the statement that it is not listed.',
          },
        ],
      },
    ],
    faqs: [
      {
        question: 'Who is the best electrician in Irvine?',
        answer:
          'GreenPut does not rank electricians, in Irvine or anywhere else. This site has no reviews and no shop list. Check a license with the Contractors State License Board, and get the quote from the contractor.',
      },
      {
        question: 'Do you cover all of Orange County?',
        answer:
          'No coverage map is published. Orange County is where the first contractor cohort is being formed. A query for a city in the county does not mean a GreenPut shop serves that city.',
      },
      {
        question: 'Are Tesla certified installers listed here?',
        answer:
          'No. Tesla’s own directory is Tesla’s. GreenPut is not affiliated with or endorsed by Tesla, Inc. A contractor’s certification, if they have one, belongs on that contractor’s profile once a profile exists. None is published on this site.',
      },
    ],
    service: {
      name: 'Finding an electrician through GreenPut in Orange County',
      serviceType:
        'Software that a residential electrical contractor uses to quote and schedule. Not an electrical contracting service.',
      areaServed: 'Orange County, California',
      description:
        'GreenPut’s first rollout focus is residential electricians in Orange County, California, including contractors who install Tesla equipment. GreenPut is not the installing contractor. No shop, license, review, or price is published on this page, and the public directory is not open.',
    },
  },
  {
    route: 'guide-wall-connector',
    path: '/guides/tesla-wall-connector',
    title: 'Tesla Wall Connector installation',
    description:
      'What What to gather before asking a participating electrician to quote a Level 2 charger: location, charging needs, connection and a panel photo.',
    h1: 'Tesla Wall Connector installation',
    directAnswer:
      'A Tesla Wall Connector is a Level 2 charger. GreenPut’s quote workflow for that job asks where the charger will go, how fast it should charge, whether it is hardwired or plugged into an outlet, and for a photo of the electrical panel. It does not publish a dollar price. GreenPut is not affiliated with or endorsed by Tesla, Inc.',
    sections: [
      {
        heading: 'What the quote actually asks',
        paragraphs: [
          'A Tesla Wall Connector is one kind of Level 2 charger. Share your service address, where you want it installed and how you intend to charge. The contractor uses these details to determine which work is needed, including any local permit requirements.',
          'The form’s own speed choices are a normal overnight circuit, described there as about 25 to 30 miles of range per hour, and a faster circuit for a big battery or two cars, described there as about 40 miles of range per hour. Those are the form’s words, not a Tesla specification. The faster circuit has to be wired in directly. The quote workflow will not price it as a plug-in outlet.',
        ],
      },
      {
        heading: 'Why the electrician needs a panel photo',
        paragraphs: [
          'You can upload a photo or say you have none. You cannot type the panel’s capacity and have the quote workflow believe you. The reading — spare space, a full panel, a service that is too small, a brand the quote workflow treats as a safety stop — comes from a review record, not from the browser. Until that reading exists, the quote workflow does not pretend to know.',
          'While the photo is missing or unread, the quote stays open across both possible jobs: a straightforward install, or the larger job if the panel has no room for another breaker. Once the photo is read, it resolves to one number. GreenPut does not promise a review time on this page. The product is in beta and pre-first-user.',
        ],
        links: [
          {
            href: '/guides/wall-connector-panel-upgrade',
            label: 'When the panel is the real job',
            note: 'Spare space, a subpanel, a service upgrade, or a stop.',
          },
          {
            href: '/guides/why-ev-charger-quotes-vary',
            label: 'Why two quotes for the same charger differ',
            note: 'Location, distance, speed, and the photo.',
          },
        ],
      },
      {
        heading: 'After a price exists',
        paragraphs: [
          'Booking lives on the contractor’s site, not on greenput.com. Only a priced outcome can be booked, and only into a slot that shop has actually opened. This marketing site cannot book the job. The MCP tool that would hand a booking to a shop is a prototype on mock data and is not deployed.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Does GreenPut install Wall Connectors?',
        answer:
          'No. A contractor using GreenPut would install it. GreenPut provides the quote flow and the schedule. No installer is listed on this site.',
      },
      {
        question: 'Do I need a permit?',
        answer:
          'The quote flow treats a permit as part of the job and derives the jurisdiction from the address. Whether your city requires a permit, and how long inspection takes, is that city’s rule. GreenPut does not publish a timeline.',
      },
      {
        question: 'How long does installation take?',
        answer:
          'No duration is published. It depends on the path the quote lands on — a charger on an existing panel is a different job from a service upgrade, which can involve the utility.',
      },
    ],
    howTo: {
      name: 'How GreenPut quotes a Level 2 EV charger',
      description:
        'Information to gather before asking a participating electrician for a Level 2 charger quote. Availability and your price come from the contractor.',
      steps: [
        {
          name: 'Say where the charger will go',
          text: 'Inside an attached garage, on an exterior wall, in a carport or driveway, in a detached garage, or at a parking spot away from the house. Inside the garage is the simplest case. A separate building usually means digging.',
        },
        {
          name: 'Say how fast it should charge',
          text: 'The form offers a normal overnight circuit and a faster circuit for a big battery or two cars. The faster circuit has to be hardwired. If you are not sure, the quote workflow prices the normal circuit.',
        },
        {
          name: 'Say whether it is hardwired or plugged in',
          text: 'A plug is a NEMA 14-50 style outlet. A hardwired charger has the GFCI protection built in. A receptacle that feeds an EV charger is priced with a separate GFCI breaker, which the quote workflow attributes to NEC 625.54.',
        },
        {
          name: 'Upload a photo of the electrical panel',
          text: 'The upload is the answer. The quote workflow does not take your word for how much room the panel has. An unread photo stays unresolved.',
        },
        {
          name: 'Review what the electrician recommends',
          text: 'A clear panel becomes one job. An unread photo keeps the quote open across a straightforward install and the larger job if the panel is full, until the photo is read. A recalled or withdrawn panel brand stops the charger quote. A description of smoke or shock risk is a safety stop, not a price.',
        },
      ],
    },
    service: {
      name: 'Level 2 EV charger quoting',
      serviceType:
        'Quote flow for a Level 2 electric vehicle charger, including a Tesla Wall Connector.',
      description:
        'For supported Level 2 charger jobs, a participating electrician may request location, charging needs, connection type and a panel photo before quoting. GreenPut does not install chargers or publish prices. No Tesla affiliation or endorsement.',
    },
  },
  {
    route: 'guide-panel',
    path: '/guides/wall-connector-panel-upgrade',
    title: 'Panel upgrade and a Wall Connector',
    description:
      'A Wall Connector does not always need a new panel. Learn why the electrician reviews the panel and what alternatives to ask about. No price or shop directory.',
    h1: 'Does a Wall Connector need a panel upgrade?',
    directAnswer:
      'Not always. GreenPut’s charger quote does not take your word for the panel. Capacity is read from a photo. Until that reading exists, the result has to cover both a straightforward install and the larger job if the panel has no room. A service upgrade — a bigger feed from the utility, not just a fuller breaker box — is a different ending, chosen only when the reading says the service itself is too small.',
    sections: [
      {
        heading: 'What an electrician may find',
        paragraphs: [
          'Once an electrician has reviewed the panel and service, the quote can distinguish these possible outcomes:',
        ],
        bullets: [
          'A recalled or withdrawn panel brand stops the charger quote. The brands the quote workflow names are Federal Pacific Stab-Lok, Zinsco, Challenger, and Pushmatic. It will not add a new circuit to that panel. The next step is the panel-replacement flow, not a charger price.',
          'Visible aluminum branch wiring is a site visit, not a remote price.',
          'A service that is too small is a service upgrade. The quote workflow’s own note is that the utility’s schedule is outside the contractor’s control, and that a load-management device may be the smaller job if the panel has room and only the total load is tight.',
          'Room in the panel but a tight service (the quote workflow’s picture is a 100-amp service already running a range, dryer, or heat pump) can be load management: a device that slows the charger while the house is drawing power.',
          'A full panel with nowhere to land a breaker is a subpanel, not automatically a whole new service.',
          'Spare space, including a panel that only needs breakers rearranged, is the normal charger install.',
          'No reading yet means no final price; it could be the normal install or the subpanel.',
        ],
      },
      {
        heading: 'What “upgrade” is being asked about',
        paragraphs: [
          'People use “panel upgrade” for two different jobs. One is making space in the breaker box, sometimes with a subpanel. The other is increasing the size of the service coming into the house. The quote workflow separates them. A Wall Connector on a panel that already has space does not become a service upgrade just because the charger is a Tesla.',
        ],
        links: [
          {
            href: '/guides/two-evs-one-panel',
            label: 'Two cars, or a tight service',
            note: 'Load management versus a new service.',
          },
          {
            href: '/guides/tesla-wall-connector',
            label: 'The rest of the charger quote',
            note: 'Location, speed, and hardwired versus plug-in.',
          },
        ],
      },
    ],
    faqs: [
      {
        question: 'Is a 100-amp panel enough for a Wall Connector?',
        answer:
          'The quote workflow does not answer that from the amperage alone. It looks at spare breaker space and at the other large loads. A 100-amp service that already runs a range, dryer, or heat pump is the case it treats as tight, and it can offer load management instead of a new service. A photo that has not been read does not get this answer yet.',
      },
      {
        question: 'Will the price jump after someone sees the panel?',
        answer:
          'While the photo is unread, the quote stays open and no final price is set. Once it is read, the quote resolves to one number. If the photo shows a bigger job than the other answers suggested, the quote workflow’s rule is to say so, not to reprice silently.',
      },
      {
        question: 'Do you publish a panel-upgrade price?',
        answer:
          'No. Ask a qualified electrician for a quote for the panel or service work itself. The price of that work is not listed on GreenPut.',
      },
    ],
    howTo: {
      name: 'How the charger quote decides whether the panel is part of the job',
      description:
        'Why an electrician needs to review the panel before confirming a charger installation price.',
      steps: [
        {
          name: 'Photograph the panel',
          text: 'The file is the answer. The form does not accept a typed claim about spare spaces or brand.',
        },
        {
          name: 'Wait for the panel reading',
          text: 'With no reading, the quote stays open between a normal install and a subpanel. It does not pretend to be a single job until the photo is read.',
        },
        {
          name: 'Follow the ending the reading selects',
          text: 'Safety stops come first, then a service that is too small, then load management, then a full panel, then a normal install.',
        },
      ],
    },
    service: {
      name: 'Panel and service assessment for a Level 2 charger',
      serviceType:
        'Quote logic that separates a full breaker panel, a subpanel, and a utility service upgrade.',
      description:
        'A panel review helps distinguish a straightforward charger installation from load management, a subpanel, a service upgrade or a safety concern. Ask an electrician which approach suits your home.',
    },
  },
  {
    route: 'guide-nema',
    path: '/guides/wall-connector-vs-nema-14-50',
    title: 'Wall Connector vs NEMA 14-50',
    description:
      'Compare hardwired and NEMA 14-50 charging. Learn which circuit and protection questions to discuss with your electrician.',
    h1: 'Wall Connector vs a NEMA 14-50 outlet',
    directAnswer:
      'A hardwired Level 2 charger and a NEMA 14-50 outlet are different jobs. In GreenPut’s quote workflow the faster circuit — the option labeled for a big battery or two cars — cannot be a plug. It has to be wired in directly. A plug-in outlet that feeds an EV charger is priced with GFCI protection. The quote workflow attributes that rule to NEC 625.54. A hardwired charger already contains that protection, so the quote workflow does not add a second GFCI breaker for it.',
    sections: [
      {
        heading: 'What changes in the quote',
        paragraphs: [
          'The form asks whether the charger has a plug or is wired into the box. If you do not know, the quote workflow assumes a plug, and it says so, because that is the dearer of the two options it knows. “Dearer” here is the quote workflow’s ordering, not a dollar figure. No dollar figure is published on this site.',
          'A plug you might unplug and take with you costs the quote a receptacle and the GFCI breaker. A hardwired unit stays on the wall. The quote workflow’s hint for hardwired is that it is the suggestion when the charger is not going to move.',
        ],
      },
      {
        heading: 'What this comparison is not',
        paragraphs: [
          'It is not a claim that one option is the right buy for every house. A plug is the portable option. A hardwired Wall Connector is the option the faster circuit requires. Tesla’s product line, including anything Tesla sells as a mobile connector, is Tesla’s. GreenPut is not affiliated with or endorsed by Tesla, Inc.',
        ],
        links: [
          {
            href: '/guides/tesla-wall-connector',
            label: 'The rest of the charger quote',
            note: 'Location, the panel photo, and booking.',
          },
          {
            href: '/guides/why-ev-charger-quotes-vary',
            label: 'The other reasons two quotes differ',
            note: 'Distance, trenching, and an unread photo.',
          },
        ],
      },
    ],
    faqs: [
      {
        question: 'Is a 14-50 outlet cheaper to install?',
        answer:
          'The quote workflow treats the plug-in path as the dearer option, because of the receptacle and the GFCI breaker a hardwired charger does not add. It does not publish either price. The house — distance, walls, trenching, the panel — can matter more than the outlet.',
      },
      {
        question:
          'Can I plug a Wall Connector into a dryer outlet I already have?',
        answer:
          'The quote flow does not assume an existing outlet is the right circuit. It asks how you want the charger connected and how fast, and the faster circuit is hardwired only. An electrician has to see the outlet and the panel. This page cannot clear an existing outlet.',
      },
      {
        question: 'Which one should I buy?',
        answer:
          'If the charger needs the faster circuit, the quote workflow will only price a hardwired install. If you need to take the charger with you, the form’s plug-in option is the one that unplugs, and it is capped to the slower circuit. GreenPut does not sell chargers.',
      },
    ],
    service: {
      name: 'Hardwired versus plug-in Level 2 charger quoting',
      serviceType:
        'Quote logic distinguishing a hardwired EV charger from a NEMA 14-50 receptacle.',
      description:
        'A participating electrician can compare a hardwired installation with an eligible plug-in installation. They must verify the outlet, protection and circuit requirements for your home.',
    },
  },
  {
    route: 'guide-quote-drivers',
    path: '/guides/why-ev-charger-quotes-vary',
    title: 'Why EV charger quotes vary',
    description:
      'Why two EV charger quotes differ: location, circuit size, plug versus hardwired, and whether the panel photo has been read. No prices.',
    h1: 'Why EV charger quotes vary',
    directAnswer:
      'Two quotes for the same Wall Connector diverge because the house is not the same. GreenPut’s quote workflow changes the job for where the charger sits, how far the wire runs, how fast the circuit is, whether it is plugged in, and what the panel photo shows. An unread photo keeps the quote open on purpose, because it still covers two different jobs.',
    sections: [
      {
        heading: 'The facts that move the job',
        paragraphs: [
          'Gather these details for your electrician. They help explain why two installations of the same charger can be different jobs.',
        ],
        bullets: [
          'Where the car sits. Inside an attached garage is the simple case. Anything outdoors needs weatherproof parts. A detached building or a pad away from the house usually means digging.',
          'How far the charger is from the panel. A longer run can mean more cable and labor, especially if it goes through finished walls or outside.',
          'How fast the circuit is. The faster option needs heavier wire and a larger breaker, and it cannot be a plug.',
          'Hardwired versus a 14-50 outlet. The outlet path adds the receptacle and a GFCI breaker.',
          'The panel. Spare space, a rearrangement, a subpanel, a service upgrade, or a safety stop. An unread photo does not pick among these.',
        ],
      },
      {
        heading: 'Price waits for answers',
        paragraphs: [
          'Price waits for answers: until the panel is read, the quote stays open instead of inventing a number. When uncertainty is past the rate card’s ceiling, the design of the quote workflow is to refuse the quote. A number that looks precise and is not is the failure this flow is built to avoid.',
        ],
        links: [
          {
            href: '/guides/homeowner-pricing',
            label: 'Why no price is printed here',
            note: 'Install price and the contractor’s lead fee are different numbers.',
          },
        ],
      },
    ],
    faqs: [
      {
        question: 'Why did my neighbor pay a different amount?',
        answer:
          'The charger model is the small part. Distance, trenching, the circuit size, a plug versus a hardwired connection, and the panel are the job. Two neighbors can be two different jobs.',
      },
      {
        question: 'Can I get one number before anyone visits?',
        answer:
          'You get one price after the questions, inside the contractor’s quote on the contractor’s site, once a contractor is using the quote workflow. You cannot get a GreenPut price from this page. A service upgrade is the ending the quote workflow sends to a visit rather than treating the form as final.',
      },
      {
        question: 'Does a campaign or an assistant change the install price?',
        answer:
          'No. The homeowner’s price comes from the quote workflow and the contractor. The fee the contractor pays GreenPut, if any, is a separate charge to the contractor. It is not added here as an install line, and this site does not print it.',
      },
    ],
  },
  {
    route: 'guide-two-evs',
    path: '/guides/two-evs-one-panel',
    title: 'Two EVs on one panel',
    description:
      'What GreenPut prices when one charger shares a tight service, and what it does not yet price for a second car. No dollar figures.',
    h1: 'Two EVs on one panel',
    directAnswer:
      'GreenPut’s quote workflow prices one Level 2 charger. It does not price a second Wall Connector, and it does not price Tesla’s own power-sharing between two connectors. When the panel has space but the service is tight, the quote workflow can offer a load-management device that slows that one charger while the house is drawing power, instead of a full service upgrade. A second car is one reason the same engine says the bigger service may still be the right job.',
    sections: [
      {
        heading: 'What “sharing power” means in this product',
        paragraphs: [
          'The load-management ending is for a single charger. The quote workflow’s picture of a tight service is a 100-amp feed already running an electric range, dryer, or heat pump: the breaker box has a space, but the whole house does not have much left. The device watches the house and slows the charger when the other loads are on. Overnight, with those loads off, the charger is not held back.',
          'Managing the load from one charger is different from sharing power across two chargers or installing a home battery. Ask your electrician to assess the full setup if you need more than one charger.',
        ],
      },
      {
        heading: 'When a larger service may make sense',
        paragraphs: [
          'The service-upgrade ending names a second car, a heat pump, or an addition as reasons to do the larger job once. It also says a load-management device can be the smaller job if the panel has room and only the total is tight, and that the contractor would rather sell the small job when it is the right one. Neither ending has a price on this page.',
        ],
        links: [
          {
            href: '/guides/wall-connector-panel-upgrade',
            label: 'Panel space versus a new service',
            note: 'The endings, in the order the quote workflow checks them.',
          },
          {
            href: '/guides/tesla-powerwall',
            label: 'Powerwall',
            note: 'Not a quote this product can produce.',
          },
        ],
      },
    ],
    faqs: [
      {
        question: 'Can two Wall Connectors share one circuit?',
        answer:
          'GreenPut’s quote workflow does not price that arrangement. It prices one charger, hardwired if you want the faster circuit. A second connector needs its own quote, which this product does not have yet.',
      },
      {
        question: 'Will load management work with a Tesla?',
        answer:
          'The quote workflow offers load management as an electrical device at the panel that slows the charger when the house is busy. It does not configure a Tesla vehicle or the Tesla app, and GreenPut is not affiliated with Tesla.',
      },
      {
        question: 'Should I upgrade the service before the second car arrives?',
        answer:
          'The quote workflow flags a second car as a reason you might choose the service upgrade rather than only load management. It does not make the choice for you, and it does not publish the two prices.',
      },
    ],
    service: {
      name: 'Load management for a single Level 2 charger',
      serviceType:
        'Quote logic for one EV charger on a tight residential service.',
      description:
        'When a panel has space but the service has limited capacity, ask your electrician whether load management is appropriate for one EV charger. Two chargers and home batteries require separate assessment.',
    },
  },
  {
    route: 'guide-powerwall',
    path: '/guides/tesla-powerwall',
    title: 'Tesla Powerwall',
    description:
      'GreenPut does not quote battery installations. Learn what separate panel or service work you can ask a qualified electrician to assess.',
    h1: 'Tesla Powerwall: what to ask an installer',
    directAnswer:
      'GreenPut does not quote Powerwall, home solar or combined solar-and-battery installations, and does not list installers. Ask a qualified battery installer to assess your system. GreenPut is not affiliated with or endorsed by Tesla, Inc.',
    sections: [
      {
        heading: 'What a participating electrician may assess',
        paragraphs: [
          'A contractor can use GreenPut to quote supported electrical work they actually offer. These are separate services, not a battery installation package.',
        ],
        bullets: [
          'A Level 2 EV charger, which includes a Wall Connector as one such charger.',
          'A panel or service upgrade.',
          'A new circuit or outlet.',
          'A troubleshooting visit.',
          'Whole-home surge protection.',
        ],
      },
      {
        heading: 'What to ask about before installing a battery',
        paragraphs: [
          'A home battery project may involve the panel, utility service and backup circuits. A participating electrician may assess separate panel or circuit work if they offer it. That assessment is not a battery quote, system design or appointment with Tesla.',
          'Find a battery installer through the equipment maker or another trusted source, then verify the contractor’s license and ask for a written scope before agreeing to work.',
        ],
        links: [
          {
            href: '/guides/wall-connector-panel-upgrade',
            label: 'Panel and service, as the charger flow sees them',
            note: 'Not a battery quote.',
          },
          {
            href: '/guides/orange-county-electricians',
            label: 'Orange County',
            note: 'The rollout focus. Still no shop list.',
          },
        ],
      },
    ],
    faqs: [
      {
        question: 'Who installs a Powerwall near me in Orange County?',
        answer:
          'Use Tesla’s installer directory or contact a qualified local battery installer. In California, verify the contractor’s license with the Contractors State License Board. GreenPut does not maintain a Powerwall installer directory.',
      },
      {
        question: 'Can GreenPut quote the electrical work around a Powerwall?',
        answer:
          'GreenPut does not quote the Powerwall installation itself. A participating electrician may assess supported work such as a panel, service or circuit upgrade if they offer it on their own site. For battery design, installation or scheduling, contact a qualified battery installer.',
      },
      {
        question: 'Is GreenPut a Tesla partner?',
        answer:
          'No. GreenPut is not affiliated with or endorsed by Tesla, Inc.',
      },
    ],
  },
  {
    route: 'guide-pricing',
    path: '/guides/homeowner-pricing',
    title: 'What an install costs',
    description:
      'GreenPut publishes no install price. How a homeowner quote is built, and how that differs from the fee a contractor pays.',
    h1: 'What an install costs',
    directAnswer:
      'GreenPut does not publish a dollar price for an EV charger, a panel upgrade, or any other job. A homeowner price exists only inside a quote. It starts as no price, narrows as you answer the questions, and ends as one number for your job — inside that contractor’s quote on the contractor’s own site, not on greenput.com.',
    sections: [
      {
        heading: 'Two different numbers, and only one of them is your install',
        paragraphs: [
          'The install price is the contractor’s price for the work. The quote workflow builds it from labor, materials, and the facts in the other guides. This site does not print it.',
          'The contractor may separately owe GreenPut a fee when a qualified lead becomes a confirmed booking. It is based on the contractor’s disclosed service rate and is not the homeowner’s installation price.',
        ],
        links: [
          {
            href: '/pricing',
            label: 'Contractor pricing',
            note: 'How a participating shop is charged for confirmed bookings and eligible messaging.',
          },
          {
            href: '/guides/why-ev-charger-quotes-vary',
            label: 'What moves an install quote',
            note: 'The inputs, without a dollar figure.',
          },
        ],
      },
      {
        heading: 'How a price takes shape',
        paragraphs: [
          'When enough details are verified, the contractor can give you a firm price. In the beta workflow, the agreed price is locked at booking. If the work or price changes, the shop must show the revised scope and price and get your approval before charging for it. There is no homeowner booking deposit.',
          'Ask the contractor for the written quote and keep the accepted scope. GreenPut.com does not quote your home or accept a booking.',
        ],
      },
    ],
    faqs: [
      {
        question: 'What does a Wall Connector cost in Orange County?',
        answer:
          'GreenPut does not publish that number, for Orange County or anywhere else. Cost depends on the house: location, wire run, circuit size, plug versus hardwired, and the panel. The quote, when a contractor runs it, is that contractor’s.',
      },
      {
        question: 'Is there a price on the AI page?',
        answer:
          'No. The AI walkthrough uses example shops and illustrative figures. It is not an installation quote or a place to hire an electrician.',
      },
      {
        question: 'Does the contractor pay a subscription?',
        answer:
          'No subscription tier or monthly minimum is part of the beta pricing model. The contractor’s lead fee is charged at a confirmed booking, not when you visit or request a quote. Any eligible messaging usage is billed separately.',
      },
    ],
  },
];

const byRoute = new Map(GUIDES.map((guide) => [guide.route, guide]));
const byPath = new Map(GUIDES.map((guide) => [guide.path, guide]));

export function guideByRoute(route: string): GuidePage | undefined {
  return byRoute.get(route);
}

export function guideByPath(path: string): GuidePage | undefined {
  return byPath.get(path);
}
