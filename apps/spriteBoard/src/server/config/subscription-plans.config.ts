interface PlanFeature {
  description: string;
  title: string;
}

interface PlanConfig {
  badge: string;
  buttonText: string;
  description: string;
  features: PlanFeature[];
  id: 'pro';
  isPopular: boolean;
  name: string;
  prices: {
    oneTime: {
      '1_month': number;
      '6_months': number;
      '12_months': number;
    };
    recurring: {
      monthly: number;
      yearly: number;
    };
  };
  storageLabel: string;
  tagline: string;
}

const PRO_PLAN: PlanConfig = {
  badge: 'Most Popular',
  buttonText: 'Get SpriteBoard Pro',
  description: 'Unlock real-time publication analytics, post-publish editing, expanded secret messages, and higher open canvas quotas.',
  features: [
    {
      description: 'Track live hover impressions, clicks, and redirects per publication with PDF report exports.',
      title: 'Real-Time Analytics',
    },
    {
      description: 'Update allowed titles, descriptions, links, and metadata on published placements.',
      title: 'Post-Publish Editing',
    },
    {
      description: 'Expand coordinate-linked secret messages from 500 to 2,500 characters.',
      title: 'Extended Secret Messages',
    },
    {
      description: 'Place up to 15 pixels per batch with a 15-second recharge on open canvases.',
      title: 'Open Canvas Boost',
    },
    {
      description: 'Browse and paint across all canvases with zero ads in the drawer or interruptions.',
      title: 'Ad-Free Experience',
    },
  ],
  id: 'pro',
  isPopular: true,
  name: 'SpriteBoard Pro',
  prices: {
    oneTime: {
      '1_month': 4.99,
      '6_months': 24.99,
      '12_months': 39.99,
    },
    recurring: {
      monthly: 4.99,
      yearly: 2.99,
    },
  },
  storageLabel: 'Expanded creator & brand limits',
  tagline: 'Real-time analytics, post-publish editing, extended secret messages, and faster open canvas quotas.',
};

function getProPlanConfig(adsEnabled: boolean): PlanConfig {
  if (adsEnabled) {
    return PRO_PLAN;
  }
  return {
    ...PRO_PLAN,
    features: PRO_PLAN.features.filter((feature) => feature.title !== 'Ad-Free Experience'),
  };
}

function getPriceAmount(billingType: 'one_time' | 'recurring', period: '1_month' | '6_months' | '12_months' | 'monthly' | 'yearly'): number {
  if (billingType === 'recurring') {
    return period === 'yearly' ? Number((PRO_PLAN.prices.recurring.yearly * 12).toFixed(2)) : PRO_PLAN.prices.recurring.monthly;
  }
  if (period === '6_months') return PRO_PLAN.prices.oneTime['6_months'];
  if (period === '12_months') return PRO_PLAN.prices.oneTime['12_months'];
  return PRO_PLAN.prices.oneTime['1_month'];
}

function calculatePeriodEnd(startDate: Date, billingType: 'one_time' | 'recurring', period: '1_month' | '6_months' | '12_months' | 'monthly' | 'yearly'): Date {
  const end = new Date(startDate.getTime());
  if (billingType === 'recurring') {
    if (period === 'yearly') {
      end.setFullYear(end.getFullYear() + 1);
    } else {
      end.setMonth(end.getMonth() + 1);
    }
  } else {
    if (period === '12_months') {
      end.setFullYear(end.getFullYear() + 1);
    } else if (period === '6_months') {
      end.setMonth(end.getMonth() + 6);
    } else {
      end.setMonth(end.getMonth() + 1);
    }
  }
  return end;
}

export {
  PRO_PLAN,
  calculatePeriodEnd,
  getPriceAmount,
  getProPlanConfig
};

export type {
  PlanConfig,
  PlanFeature
};
