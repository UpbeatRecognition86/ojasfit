// Words of Home, what its coach says, and the sheet that changes today's workout.
// key: [English, Hindi]. A key lives in one file only (see ../i18n.js).
export default {
  // Top of the page and the week
  todayShort: ['Today', 'आज'],
  hello: ['Namaste, {name}', 'नमस्ते, {name}'],
  weekLine: ['{n} of {g} this week', 'इस हफ़्ते {g} में से {n}'],

  // Today's card
  startWorkout: ['Start workout', 'कसरत शुरू करें'],
  journeyDone: ['Journey complete! Pick your next one.', 'यात्रा पूरी! अगली चुनिए।'],
  chooseJourney: ['Choose a journey', 'यात्रा चुनें'],
  badge_bench: ['Benchmark test', 'बेंचमार्क टेस्ट'],
  pctDone: ['{n}% complete', '{n}% पूरा'],
  restDay: ['Rest day', 'आराम का दिन'],
  restSub: ['Muscles get stronger while you recover. A walk or light stretching is perfect today.', 'आराम के दौरान ही मांसपेशियाँ मज़बूत होती हैं। आज टहलना या हल्की स्ट्रेचिंग सबसे अच्छी है।'],
  journeyEnds: ['Your journey ends here', 'आपकी यात्रा यहीं पूरी होती है'],
  adjustedNote: ['Set from your last rating.', 'आपकी पिछली रेटिंग के हिसाब से तय किया गया।'],
  startEarly: ['Start this one now', 'इसे अभी शुरू करें'],
  light_deload: ['Recovery week: fewer sets and a shorter session, on purpose.', 'रिकवरी हफ़्ता: जान-बूझकर कम सेट और छोटा सेशन।'],
  light_comeback: ['First session after a break: fewer sets and reps, on purpose.', 'लंबे आराम के बाद पहला सेशन: जान-बूझकर कम सेट और रेप्स।'],

  // A workout left half way
  resumeChip: ['Not finished yet', 'अभी बाक़ी है'],
  resumeAt: ['You stopped at {x}', 'आप यहाँ रुके थे: {x}'],
  resumeBtn: ['Resume', 'जारी रखें'],
  resumeDrop: ['Start again from the beginning', 'शुरू से दोबारा करें'],

  // A day that is trained
  roundsLbl: ['Rounds', 'राउंड'],
  doneChip: ['Done', 'हो गया'],
  whatYouDid: ['What you did', 'आपने क्या किया'],
  nextTitle: ['Your next workout', 'आपकी अगली कसरत'],
  seeRecap: ['See recap and share', 'नतीजा देखें और शेयर करें'],

  // Changing today's workout (Adapt.jsx)
  adaptBtn: ['Adapt session', 'सेशन बदलें'],
  adaptHint: ['Quiet · 15 min · Sore', 'शांत · 15 मिनट · दर्द'],
  adaptTitle: ["Adapt today's session", 'आज का सेशन बदलें'],
  adaptSub: ['The Coach rebuilds your workout instantly', 'कोच तुरंत आपकी कसरत दोबारा बनाता है'],
  optQuietD: ['No jumping or stomping. Good for flats', 'कोई कूद या धमक नहीं। फ़्लैट के लिए सही'],
  optTight: ['Small space', 'कम जगह'],
  optTightD: ['Stays within a yoga mat', 'योगा मैट जितनी जगह में'],
  optTime: ['Time today', 'आज कितना समय है'],
  time_0: ['Full', 'पूरा'],
  time_20: ['20 min', '20 मिनट'],
  time_15: ['15 min', '15 मिनट'],
  optSore: ['Sore or painful today', 'आज दर्द या अकड़न'],
  applyAdapt: ['Apply & rebuild workout', 'लागू करें और कसरत बनाएँ'],
  adapted: ['Adapted for today', 'आज के लिए बदला गया'],

  // What the coach says (coach.js)
  c_journeyDone: ['{name}, you finished the whole journey. That takes real discipline. Pick the next one when you are ready.', '{name}, आपने पूरी यात्रा पूरी कर ली। यह सच्चा अनुशासन है। तैयार हों तो अगली चुनिए।'],
  c_weekDone: ['All {n} sessions done this week. Rest, eat well and sleep before the next one.', 'इस हफ़्ते के सभी {n} सेशन पूरे। अगले से पहले आराम करें, अच्छा खाएँ और सोएँ।'],
  c_pb: ['A new personal best, {name}! Same work, less time. That is fitness you can measure.', 'नया रिकॉर्ड, {name}! वही कसरत, कम समय। यह फ़िटनेस साफ़ नापी जा सकती है।'],
  c_doneToday: ['Good work today. Drink some water and stretch a little before bed.', 'आज बढ़िया काम किया। थोड़ा पानी पिएँ और सोने से पहले हल्की स्ट्रेचिंग करें।'],
  c_longGap: ['Welcome back, {name}. No guilt. Today is lighter on purpose: fewer sets, and we build again from here.', 'वापसी पर स्वागत है, {name}। कोई अफ़सोस नहीं। आज जान-बूझकर हल्का है: कम सेट, और यहीं से फिर बढ़ेंगे।'],
  c_gap: ['It has been {n} days. Even a short session today keeps the habit alive. Tap "Adapt session" to cut it to 15 or 20 minutes.', '{n} दिन हो गए। आज छोटा सेशन भी आदत बनाए रखेगा। "सेशन बदलें" दबाकर इसे 15 या 20 मिनट का कर लें।'],
  c_lastOfWeek: ['One session left this week. Finish it and the week is yours.', 'इस हफ़्ते बस एक सेशन बाक़ी। इसे पूरा करें और हफ़्ता आपका।'],
  c_ready: ['{n} sessions left this week. Today is a good day for one.', 'इस हफ़्ते {n} सेशन बाक़ी हैं। आज एक के लिए अच्छा दिन है।'],
  c_easy: ['Last session felt light, so I have added a little. Expect more today.', 'पिछला सेशन हल्का लगा, इसलिए मैंने थोड़ा बढ़ाया है। आज थोड़ा ज़्यादा होगा।'],
  c_hard: ['Last session was heavy, so today is dialled back. Focus on clean form.', 'पिछला सेशन भारी था, इसलिए आज थोड़ा हल्का है। सही तरीक़े पर ध्यान दें।'],
  c_welcome: ['Namaste {name}! We start with a short benchmark test. You repeat it at the end to see how far you have come.', 'नमस्ते {name}! शुरुआत एक छोटे बेंचमार्क टेस्ट से। यही टेस्ट अंत में दोबारा होगा, ताकि आप अपनी तरक़्क़ी देख सकें।'],
  c_pain: ['Something hurt last time, so I have left it out. If the pain is sharp or stays, see a doctor before you train.', 'पिछली बार दर्द हुआ था, इसलिए वह कसरत हटा दी है। दर्द तेज़ हो या बना रहे, तो कसरत से पहले डॉक्टर को दिखाएँ।'],
  c_weekRun: ['Weekly goal met {n} weeks in a row. That is how it sticks.', 'लगातार {n} हफ़्ते लक्ष्य पूरा। आदत ऐसे ही बनती है।'],
  c_keepWeeks: ['You have met your goal {n} weeks in a row. {left} to go this week.', 'आपने लगातार {n} हफ़्ते लक्ष्य पूरा किया है। इस हफ़्ते {left} बाक़ी।'],
  c_start: ['That is your starting time, {name}. Next time on this Peak you race yourself.', '{name}, यह आपका शुरुआती समय है। अगली बार इस चोटी पर मुक़ाबला ख़ुद से होगा।'],
}

// One a day, on rest days.
export const TIPS = [
  ['Walk for 10 minutes after dinner. It helps digestion and blood sugar.', 'रात के खाने के बाद 10 मिनट टहलें। इससे पाचन और शुगर दोनों में मदद मिलती है।'],
  ['Add a katori of dal, curd or paneer to every meal for protein.', 'हर खाने में एक कटोरी दाल, दही या पनीर जोड़ें — प्रोटीन के लिए।'],
  ['Cut one spoon of sugar from your chai this week.', 'इस हफ़्ते अपनी चाय से एक चम्मच चीनी कम करें।'],
  ['Fill half your thali with sabzi and salad first.', 'पहले अपनी आधी थाली सब्ज़ी और सलाद से भरें।'],
  ['Short on time? Even 5 minutes counts. Do a quick workout.', 'समय कम है? 5 मिनट भी गिने जाते हैं। एक झटपट कसरत कर लें।'],
  ['Keep a water bottle where you can see it.', 'पानी की बोतल ऐसी जगह रखें जहाँ वह दिखती रहे।'],
  ['Sleep 7–8 hours. Muscles get stronger while you rest.', '7–8 घंटे सोएँ। आराम के दौरान ही मांसपेशियाँ मज़बूत होती हैं।'],
  ['Take the stairs today instead of the lift.', 'आज लिफ़्ट की जगह सीढ़ियाँ लें।'],
  ['Roasted chana or a fruit beats namkeen and biscuits at 5 pm.', 'शाम 5 बजे नमकीन-बिस्कुट की जगह भुना चना या फल बेहतर है।'],
  ['Exercise with a family member — you are both more likely to continue.', 'परिवार के किसी सदस्य के साथ कसरत करें — दोनों के जारी रखने की संभावना बढ़ती है।'],
]
