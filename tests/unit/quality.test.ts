import { describe, expect, it } from 'vitest';
import { parseKeyword } from '@/lib/pipeline/matching';
import { assessPost, type QualityInput } from '@/lib/pipeline/quality';

// Invented posts in the shapes found in real search results.
function verdict(text: string, keyword: string, extra: Partial<QualityInput> = {}, competitors: string[] = []) {
  const [title, ...rest] = text.split('\n');
  const post: QualityInput = { title: rest.length ? title : null, content: rest.length ? rest.join('\n') : text, community: null, ...extra };
  const v = assessPost(post, { competitors, subjectStems: parseKeyword(keyword).subjectStems });
  return v.keep ? 'keep' : v.reason;
}

describe('assessPost keeps people who are asking', () => {
  it.each([
    ['Need advice on branding and a website for our jewellery shop\nWe have a physical shop and want to sell online. Should we hire an agency or a freelancer?', 'need a website developer'],
    ["We're looking for a creative agency\nOur skincare brand is launching in March and we need help with brand identity and packaging.", 'looking for a branding agency'],
    ['I need a Framer developer to build a 5-page site. Budget is $350.', 'need a website developer'],
    ['[Hiring] Web developer for a small business site, $70 fixed', 'need a website developer'],
    ['Can anyone recommend a bookkeeper for a small ecommerce business?', 'bookkeeper for ecommerce'],
    ['Any good alternatives to Mailchimp?\nPricing jumped again for our 5k list.', 'mailchimp alternative'],
    ['What CRM do you all use for a 3-person agency?', 'crm for agencies'],
    ['Local website developer recommendations?\nLooking for someone in Perth to redo our cafe site.', 'need a website developer'],
    ['So frustrated with HubSpot. Reporting is a nightmare and support takes days.', 'hubspot', {}, ['HubSpot']],
    ['Thinking of switching from Webflow, the CMS limits are killing us. Is there a better option for a content-heavy site?', 'webflow'],
  ])('%s', (text, keyword, extra = {}, competitors = []) => {
    expect(verdict(text, keyword, extra as Partial<QualityInput>, competitors as string[])).toBe('keep');
  });
});

describe('assessPost drops posts that are not leads', () => {
  it.each([
    ['Need a professional website for your business? We build modern sites in days. Explore our services: example.com #WebDesign #SmallBusiness', 'need a website developer', 'seller'],
    ["Hey everyone, I'm currently offering affordable website development. If you need a site, DM me.", 'need a website developer', 'seller'],
    ['Need custom software that fits the way your business works? Acme Labs builds custom apps for teams. https://example.com', 'need custom business software', 'seller'],
    ['Senior Product Designer (Remote)\nWe are hiring a full-time product designer. Salary $120k-$150k per year. Responsibilities: own the design system. Apply now.', 'recommend a product designer', 'job_ad'],
    ["I'm a web developer looking for work. Open to opportunities, happy to share my GitHub.", 'need a website developer', 'job_seeker'],
    ['Looking for a technical co-founder\nI have the idea for a branding SaaS and need a developer. Equity only.', 'agency for brand identity', 'partner_search'],
    ['Top 10 branding agencies in 2027\nHere is our list of the best branding agencies this year.', 'looking for a branding agency', 'content'],
    ['Need a branding designer (CLOSED)\nThanks all, we found someone.', 'looking for a branding agency', 'closed'],
    ['Need feedback on my new portfolio website\nI made it with Next.js, what do you think?', 'need a website developer', 'no_request'],
    ['Website developer tools have changed a lot. Most teams now ship with a framework and a CMS.', 'need a website developer', 'no_request'],
    ['[Hiring] Senior Product Designer at Acme · Remote\nSenior Product Designer at Acme  📍 Location: Remote  ⏰ Type: Full-time  📋 Job board: Example', 'recommend a product designer', 'job_ad'],
    ['Acme Hiring: Custom Software Engineer | 0–2 Years | Pune\nFreshers can apply.', 'need custom business software', 'job_ad'],
    ["Looking for IT Job Opportunities | Web Development | Remote\nI'm currently looking for IT job opportunities and would appreciate referrals.", 'need a website developer', 'job_seeker'],
    ['Need some internships for web dev\nDrop suggestions please.', 'need a website developer', 'job_seeker'],
    ['[DEV] Looking for testers for my free website\nTry it and tell me what breaks.', 'need a website developer', 'seller'],
    ['NoteApp: Free alternative to Milanote. New in v1.8: due dates\nWe are the devs, ask us anything.', 'milanote alternative', 'seller'],
    ['Can someone suggest how much I should charge for developing a 5-page website?', 'need a website developer', 'seller'],
    ['Looking for a sales partner for my web development studio\n30% commission on every client you bring.', 'need a website developer', 'partner_search'],
  ])('%s', (text, keyword, reason) => {
    expect(verdict(text, keyword)).toBe(reason);
  });

  it('keeps freelance requests that borrow job-ad wording', () => {
    const text = 'Freelance website developer needed (project + maintenance)\nWe need a website developer for a new service business. Experience: 2+ years with WordPress. Interested candidates send past work. #hiring';
    expect(verdict(text, 'need a website developer')).toBe('keep');
  });

  it('treats Reddit profile posts as self-promotion', () => {
    expect(verdict('Need a website developer? Fast turnaround, fair prices.', 'need a website developer', { community: 'r/u_somebody', hasLink: true })).toBe('seller');
  });

  it('ignores buyer words that are far from the keyword', () => {
    const text = 'Website developer here, sharing a story.\n' + 'Lorem ipsum dolor sit amet. '.repeat(10) + 'I still need to finish my thesis.';
    expect(verdict(text, 'need a website developer')).not.toBe('keep');
  });
});
