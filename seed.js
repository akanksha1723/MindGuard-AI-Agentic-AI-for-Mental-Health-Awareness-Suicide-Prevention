require('dotenv').config();   // load .env from CWD (run from server/)
const User = require('../models/User');
const Article = require('../models/Article');
const Resource = require('../models/Resource');
const connectDB = require('../config/database');

// ── Sample data ───────────────────────────────────────────────────────────────

const SAMPLE_ARTICLES = [
  {
    title: 'Understanding Anxiety: Signs, Symptoms, and Coping Strategies',
    slug: 'understanding-anxiety',
    category: 'anxiety',
    readTime: 7,
    excerpt: 'Anxiety is one of the most common mental health conditions. Learn to recognise the signs and discover evidence-based coping strategies.',
    content: `Anxiety is a natural human response to stress, but when it becomes overwhelming or persistent, it can significantly impact daily life.

Common Signs of Anxiety:
• Excessive worry about everyday situations
• Restlessness or feeling on edge
• Difficulty concentrating
• Sleep problems
• Physical symptoms: rapid heartbeat, sweating, trembling
• Avoidance of triggering situations

Evidence-Based Coping Strategies:

1. Deep Breathing (4-7-8 Technique)
Inhale for 4 counts, hold for 7, exhale for 8. This activates your parasympathetic nervous system.

2. Progressive Muscle Relaxation
Systematically tense and release muscle groups to reduce physical tension.

3. Cognitive Behavioral Therapy (CBT)
Challenge negative thought patterns. Ask yourself: "Is this thought realistic?"

4. Mindfulness Meditation
Focus on the present moment without judgment.

5. Regular Exercise
30 minutes of moderate exercise can significantly reduce anxiety symptoms.

When to Seek Professional Help:
If anxiety is interfering with your daily functioning, please consult a mental health professional. Effective treatments including therapy and medication are available.`,
    tags: ['anxiety', 'mental-health', 'coping', 'wellness']
  },
  {
    title: 'Depression: Breaking the Stigma and Finding Hope',
    slug: 'depression-breaking-stigma',
    category: 'depression',
    readTime: 6,
    excerpt: 'Depression is more than feeling sad. Understanding the reality of depression can help you or someone you love get the right support.',
    content: `Depression is a serious medical condition that affects millions of people worldwide. It is not a sign of weakness, and it is not something you can simply "snap out of."

What Depression Really Is:
Depression involves changes in brain chemistry, genetics, and life experiences. It affects how you think, feel, and function.

Common Symptoms:
• Persistent sadness or emptiness
• Loss of interest in activities once enjoyed
• Changes in appetite
• Sleep disturbances
• Fatigue and low energy
• Difficulty concentrating
• Feelings of worthlessness or guilt
• In severe cases, thoughts of death or suicide

Evidence-Based Treatments:
1. Psychotherapy (CBT, DBT, IPT)
2. Medication (antidepressants prescribed by a doctor)
3. Lifestyle changes (exercise, sleep, nutrition)
4. Social connection and support

If you or someone you know is in crisis, please call 988 (US) immediately.`,
    tags: ['depression', 'stigma', 'mental-health', 'hope']
  },
  {
    title: 'Mindfulness Meditation for Mental Wellness',
    slug: 'mindfulness-meditation-mental-wellness',
    category: 'mindfulness',
    readTime: 5,
    excerpt: 'Discover how mindfulness meditation can reduce stress, improve focus, and enhance your overall mental wellbeing with just 10 minutes a day.',
    content: `Mindfulness is the practice of paying attention to the present moment with openness and without judgment.

Scientific Benefits:
• Reduces stress hormones (cortisol)
• Decreases symptoms of anxiety and depression
• Improves emotional regulation
• Enhances focus and concentration
• Better sleep quality

Getting Started (10-Minute Practice):
1. Find a comfortable position (sitting or lying down)
2. Close your eyes or soften your gaze
3. Focus on your natural breath
4. Notice each inhale and exhale
5. When your mind wanders, gently bring attention back
6. Continue for 10 minutes

Tips for Daily Practice:
• Start with just 5 minutes
• Same time each day (morning works well)
• Use apps like Headspace or Calm
• Remember: the goal is awareness, not an empty mind`,
    tags: ['mindfulness', 'meditation', 'stress', 'wellness']
  },
  {
    title: 'The Science of Sleep and Mental Health',
    slug: 'sleep-mental-health-science',
    category: 'sleep',
    readTime: 6,
    excerpt: 'Sleep and mental health have a bidirectional relationship. Learn how to improve your sleep quality and protect your mental wellbeing.',
    content: `Sleep is not a luxury — it is a biological necessity. Poor sleep is both a symptom and a cause of mental health issues.

Why Sleep Matters:
• Memory consolidation and emotional processing
• Stress hormone regulation
• Brain toxin clearance
• Mood and decision-making

How Much Sleep Do You Need?
• Adults: 7–9 hours
• Teenagers: 8–10 hours
• Children: 9–12 hours

Sleep Hygiene Tips:
1. Consistent schedule — same bedtime even on weekends
2. Cool, dark, quiet room (60–67°F / 15–19°C)
3. No screens 1 hour before bed
4. No caffeine after 2 PM
5. Regular exercise (not within 3 hours of bedtime)
6. Relaxing bedtime routine (reading, gentle stretching, bath)`,
    tags: ['sleep', 'mental-health', 'wellness', 'insomnia']
  },
  {
    title: 'Managing Workplace Burnout: A Complete Guide',
    slug: 'managing-workplace-burnout',
    category: 'burnout',
    readTime: 7,
    excerpt: 'Burnout is a state of chronic stress that leads to physical and emotional exhaustion. Learn to recognise, prevent, and recover from burnout.',
    content: `Burnout was officially recognised by the WHO in 2019 as an occupational phenomenon.

The Three Dimensions (Maslach):
1. Exhaustion — Complete emotional and physical depletion
2. Cynicism — Detachment and negative feelings about work
3. Reduced efficacy — Feeling ineffective

Warning Signs:
• Chronic fatigue that does not improve with rest
• Dreading going to work
• Increased cynicism and irritability
• Physical symptoms (headaches, stomach issues)
• Declining performance

Recovery Strategies:
1. Take time off — Real disconnection is essential
2. Seek support — Talk to a therapist
3. Set boundaries — Learn to say no
4. Address root causes — Work with HR or management
5. Practice self-care — Exercise, sleep, nutrition`,
    tags: ['burnout', 'work', 'stress', 'recovery']
  },
  {
    title: 'Self-Care Essentials for Mental Wellness',
    slug: 'self-care-essentials',
    category: 'self-care',
    readTime: 4,
    excerpt: 'Self-care is not selfish. Discover practical, evidence-based self-care strategies that actually work for mental and emotional wellbeing.',
    content: `Self-care means taking deliberate actions to maintain and improve your physical and mental health.

Physical Self-Care:
• Regular exercise (150 min moderate/week)
• Nutritious diet
• Adequate sleep (7–9 hours)
• Hydration (8 glasses/day)

Emotional Self-Care:
• Journaling
• Therapy or counselling
• Setting healthy boundaries
• Practising self-compassion

Social Self-Care:
• Nurturing meaningful relationships
• Seeking community
• Asking for help when needed

Remember: You cannot pour from an empty cup. Taking care of yourself enables you to show up fully for others.`,
    tags: ['self-care', 'wellness', 'mental-health', 'boundaries']
  }
];

const SAMPLE_RESOURCES = [
  {
    name: 'National Suicide Prevention Lifeline',
    type: 'helpline',
    description: 'Free and confidential support for people in distress, prevention and crisis resources.',
    phone: '988 or 1-800-273-8255',
    website: 'https://988lifeline.org',
    country: 'United States',
    languages: ['English', 'Spanish'],
    workingHours: '24/7',
    isFree: true,
    urgencyLevel: 'crisis',
    tags: ['crisis', 'suicide', 'mental-health']
  },
  {
    name: 'Crisis Text Line',
    type: 'helpline',
    description: 'Text-based crisis intervention. Trained counsellors available via text message.',
    phone: 'Text HOME to 741741',
    website: 'https://www.crisistextline.org',
    country: 'United States',
    languages: ['English'],
    workingHours: '24/7',
    isFree: true,
    urgencyLevel: 'crisis',
    tags: ['crisis', 'text', 'mental-health']
  },
  {
    name: 'Samaritans',
    type: 'helpline',
    description: 'Emotional support for anyone in distress or struggling to cope.',
    phone: '116 123',
    email: 'jo@samaritans.org',
    website: 'https://www.samaritans.org',
    country: 'United Kingdom',
    languages: ['English'],
    workingHours: '24/7',
    isFree: true,
    urgencyLevel: 'crisis',
    tags: ['crisis', 'emotional-support']
  },
  {
    name: 'International Association for Suicide Prevention',
    type: 'ngo',
    description: 'Global network of crisis centres and suicide prevention resources.',
    website: 'https://www.iasp.info/resources/Crisis_Centres/',
    country: 'Global',
    workingHours: 'Varies by centre',
    isFree: true,
    urgencyLevel: 'crisis',
    tags: ['international', 'crisis', 'suicide-prevention']
  },
  {
    name: 'Psychology Today Therapist Finder',
    type: 'psychologist',
    description: 'Find therapists, psychiatrists, and counsellors in your area.',
    website: 'https://www.psychologytoday.com/us/therapists',
    country: 'United States',
    workingHours: 'Search available',
    isFree: false,
    urgencyLevel: 'non-crisis',
    tags: ['therapy', 'psychiatry', 'counselling']
  },
  {
    name: 'NAMI (National Alliance on Mental Illness)',
    type: 'ngo',
    description: 'Education, advocacy, support, and public awareness for mental health.',
    phone: '1-800-950-NAMI (6264)',
    website: 'https://www.nami.org',
    country: 'United States',
    workingHours: 'Mon–Fri 10am–10pm ET',
    isFree: true,
    urgencyLevel: 'all',
    tags: ['education', 'support', 'advocacy']
  },
  {
    name: 'Headspace',
    type: 'app',
    description: 'Meditation and mindfulness app with guided sessions for stress, anxiety, and sleep.',
    website: 'https://www.headspace.com',
    country: 'Global',
    workingHours: '24/7 (App)',
    isFree: false,
    urgencyLevel: 'non-crisis',
    tags: ['meditation', 'mindfulness', 'app']
  },
  {
    name: 'Calm',
    type: 'app',
    description: 'Sleep, meditation, and relaxation app.',
    website: 'https://www.calm.com',
    country: 'Global',
    workingHours: '24/7 (App)',
    isFree: false,
    urgencyLevel: 'non-crisis',
    tags: ['meditation', 'sleep', 'relaxation', 'app']
  }
];

// ── Seed runner ───────────────────────────────────────────────────────────────
const seed = async () => {
  try {
    await connectDB();
    console.log('\n🌱 Starting database seed...');

    // Clear existing data
    await Promise.all([
      User.deleteMany({}),
      Article.deleteMany({}),
      Resource.deleteMany({})
    ]);
    console.log('🗑️  Cleared existing data.');

    // Admin user
    const adminEmail = process.env.ADMIN_EMAIL || 'admin@mindguard.ai';
    const adminPassword = process.env.ADMIN_PASSWORD || 'Admin@123456';
    const admin = await User.create({
      name: 'MindGuard Admin',
      email: adminEmail,
      password: adminPassword,
      role: 'admin',
      isEmailVerified: true,
      isActive: true,
      consentGiven: true,
      consentDate: new Date()
    });
    console.log(`✅ Admin created: ${admin.email}`);

    // Demo user (pre-verified so you can log in immediately)
    const demo = await User.create({
      name: 'Demo User',
      email: 'demo@mindguard.ai',
      password: 'Demo@123456',
      role: 'user',
      isEmailVerified: true,
      isActive: true,
      consentGiven: true,
      consentDate: new Date(),
      age: 28,
      gender: 'prefer-not-to-say'
    });
    console.log(`✅ Demo user created: ${demo.email}`);

    // Articles
    const articles = await Article.insertMany(SAMPLE_ARTICLES);
    console.log(`✅ Seeded ${articles.length} articles.`);

    // Resources
    const resources = await Resource.insertMany(SAMPLE_RESOURCES);
    console.log(`✅ Seeded ${resources.length} resources.`);

    console.log('\n🎉 Seed complete!\n');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('Admin:      ' + adminEmail + ' / ' + adminPassword);
    console.log('Demo user:  demo@mindguard.ai / Demo@123456');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

    process.exit(0);
  } catch (error) {
    console.error('❌ Seed error:', error.message);
    process.exit(1);
  }
};

seed();
