/**
 * Terms & Safety Agreement — shown before signup.
 * Bump TERMS_VERSION in lib/termsVersion.js when this content changes materially.
 */

export const SAFETY_AGREEMENT_INTRO = {
  title: 'Before you enter your private space',
  subtitle: 'Please read through the safety terms to continue',
  checkboxLabel: 'I have read and agree to the Terms & Safety Agreement.',
  acceptLabel: 'I Accept',
  signupConsentNote:
    "By creating an account you agree to parlé's Terms and Conditions. Conversations are processed to provide replies. Read the Privacy notice for storage, AI processing, and deletion details.",
}

export const safetyAgreementSections = [
  {
    id: 'not-therapy',
    title: 'parlé is not therapy',
    body: [
      'parlé is not a therapist, counsellor, mental health clinic, emergency service, or substitute for professional help.',
      'It is a supportive tool to help you talk through difficult feelings and feel less alone — not a medical or clinical service.',
    ],
  },
  {
    id: 'emergency',
    title: 'Emergency and crisis disclaimer',
    body: [
      'If you are in danger, thinking about suicide or self-harm, or worried you might harm someone else, stop using this app. Get emergency help and someone you trust nearby.',
      'If this is immediate medical danger, call your local emergency number or go to the nearest emergency department. In Singapore that emergency number is 995.',
      'If you are in Singapore, you can also reach:',
      '- Samaritans of Singapore (SOS): 1767 (24 hours)',
      '- National mindline: 1771 (24 hours)',
      '- Mindline WhatsApp: 6669 1771',
      'If you are outside Singapore, contact your local emergency number and local crisis line. Do not wait on this app.',
    ],
  },
  {
    id: 'no-crisis-content',
    title: 'No suicidal or self-harm content',
    body: [
      'Suicidal talk, self-harm planning, threats of harm, or other crisis content is not tolerated in the chatbot. This app is not designed to handle emergencies.',
      'If such content is detected, the chatbot will respond with a safety message and encourage you to seek immediate real-world help instead of continuing a normal conversation.',
    ],
  },
  {
    id: 'no-romantic-ai',
    title: 'No online dating or romantic relationship with the chatbot',
    body: [
      'The AI chatbot is not a romantic partner, dating partner, boyfriend, girlfriend, or emotional replacement for a real person.',
      'You must not use the chatbot for online dating, romantic dependency, sexual conversations, or simulated romantic relationships.',
    ],
  },
  {
    id: 'journal-privacy',
    title: 'Chapters and Historical Journal',
    body: [
      'Chapters is your private video or audio reflection space. Recordings stay on this device until you save them to your account.',
      'Historical Journal is an archive of earlier written pages. Those pages stay on your logged-in account and are not shown in the admin interface.',
    ],
  },
  {
    id: 'respectful-use',
    title: 'Respectful use',
    body: [
      'You agree not to abuse, exploit, attack, or misuse the platform — including attempts to break into accounts, overload the service, or use it to harm others.',
    ],
  },
  {
    id: 'ai-limits',
    title: 'AI limitations',
    body: [
      'AI responses may not always be accurate, complete, or suitable for every situation. They can be wrong, outdated, or miss important context.',
      'Use your own judgment. Do not rely on the chatbot for decisions that need a qualified professional.',
    ],
  },
  {
    id: 'responsibility',
    title: 'Your responsibility',
    body: [
      'You are responsible for how you use parlé and for seeking professional help when you need it.',
      'By creating an account, you confirm you understand these boundaries and agree to use the platform safely and respectfully.',
    ],
  },
  {
    id: 'what-we-collect',
    title: 'What we collect',
    body: [
      'Guests: You can chat without an account. Local chat history stays in this browser. Messages are also sent to Parlé’s servers and an AI provider to generate replies. Parlé may keep an encrypted server-side guest record after replacing emails and phone numbers. A hashed IP address is used to enforce usage limits.',
      'Logged-in users: We store account details, chat history, Moments, Chapters, Historical Journal pages, and saved quotes so the service works. Signed-in chats and journal pages are encrypted at rest.',
    ],
  },
  {
    id: 'how-we-use-conversations',
    title: 'How we use your conversations',
    body: [
      'Conversations are used to generate replies, keep the history you asked to save, apply safety checks, and operate the service.',
      'Parlé does not currently run a verified pipeline that trains its own models on your chats. Server records may still be stored for service operation. Provider retention depends on the AI account settings, which are not fully verified here.',
      'Trusted service providers may process data to run the platform, including AI replies, email, analytics, and hosting.',
      'What we do:',
      '- Keep chats off any public feed',
      '- Encrypt signed-in chats, journal pages, Moments, and saved Chapter files at rest',
      '- Replace emails and phone numbers in certain stored guest and training-copy fields',
      '- Use providers to operate Parlé',
      'What this means for you:',
      'Read the Privacy notice for guest storage, AI processing, memory controls, and deletion limits. Clearing a chat on this device does not erase every server or provider copy.',
    ],
  },
  {
    id: 'your-choices',
    title: 'Your choices',
    body: [
      'You can manage your privacy settings at any time:',
      '1. Remember my conversations - controls last-session notes and, when learning is active, people or situation details you said',
      '2. Personalise my experience - controls reply-style adjustments from how you write',
      'Turning a setting off pauses that kind of new learning. It does not delete notes or chats already stored.',
    ],
  },
]

/** @deprecated Use safetyAgreementSections — kept for /terms page import compatibility */
export const termsSections = safetyAgreementSections.map((s) => ({
  title: s.title,
  body: s.body.join(' '),
}))
