import { Bot, UserRoundPen } from 'lucide-react';

/** The AI that runs on its own, described once for every screen that switches it. */
export const AI_FEATURES = {
  autopilot: {
    icon: Bot,
    title: 'Autopilot replies',
    description: 'AI answers new customers by itself. Old chats stay with you until you give them to AI.',
    cost: '1 credit for each customer message AI answers.',
    offText: 'Off: AI does not reply to anyone. 0 credits used. You reply yourself.',
  },
  autofill: {
    icon: UserRoundPen,
    title: 'Lead auto-fill',
    description: 'AI reads the chat and fills name, trip, travellers and date in the lead.',
    cost: '1 credit when AI fills details, at most 3 times per customer. Free when AI already replied to that message.',
    offText: 'Off: AI does not read chats for leads. 0 credits used. You fill the lead yourself.',
  },
};
