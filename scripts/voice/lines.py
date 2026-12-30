"""The coach's script, once. `python tools/lines.py` writes script.json and SCRIPT.md.
[[word|phonemes]] gives Kokoro the exact sounds; other engines read the word.
Hindi keeps clear of "karte hain / thak gaye" forms aimed at the listener, so it suits men and women."""
import json, os
SH = '[[Shabash|ʃˈɑːbɑːʃ]]'
L = []
def a(id, when, en, hi, sen=None, shi=None, group=None, then=None):
    L.append(dict(id=id, when=when, en=en, hi=hi, say_en=sen or en, say_hi=shi or hi, group=group or id, then=then))
def v(group, when, *rows, then=None, first=1, ids=None):   # variations: never the same one twice running
    for n, r in enumerate(rows): a(ids[n] if ids else f'{group}_{n+first}', when, r[0], r[1], *(r[2:] or ()), group=group, then=then)

# --- start
v('ready', 'Workout opens (5 s). Then the name.',
  ('Okay, get ready. We start with', 'चलिए, तैयार हो जाइए। शुरू करते हैं'),
  ("Let's begin. First one is", 'चलिए, शुरू करते हैं। सबसे पहले'),
  ('Ready? Take your place. First,', 'तैयार? जगह पर आ जाइए। पहला है'),
  ('Good to see you. We begin with', 'आइए, अच्छा लगा कि आप आए। पहले करेंगे'), then='name', ids=['get_ready', 'ready_1', 'ready_2', 'ready_3'])
a('safe', 'Once per workout, in the first warm-up move', 'If anything hurts, stop.', 'कहीं दर्द हो, तो रुक जाइए।')
a('sec_warm', 'First warm-up move starts', "Let's warm up. Nice and easy.", 'पहले थोड़ा वॉर्म-अप। आराम से।')
a('sec_main', 'Last warm-up move ends', 'Warm-up done. Now the real work.', 'वॉर्म-अप हो गया। अब असली काम।')
a('sec_cool', 'First cool-down move starts', 'Hard part is over. Now slow down and stretch.', 'मेहनत हो गई। अब आराम से स्ट्रेच करते हैं।')
# --- work starts
v('go', 'Work starts and the rest already said the name. Say this, or the cue the first time. Never the name again.',
  ('Go!', 'शुरू!'), ('Start!', 'चलिए!'), ('And, go!', 'और, शुरू!'))
# --- rest
v('next_is', 'Before the name, near the end of a rest; alone in changeovers of 10 s or less', ('Next is', 'अब करेंगे'), ('After this,', 'इसके बाद'), ('Next,', 'अगला है'), then='name')
v('rest_next', 'Rest of 11 to 25 s: opener and name in one', ('Good. Take rest. Next is', 'बढ़िया। थोड़ा आराम। अब करेंगे'), ('Rest now. Next,', 'आराम कीजिए। इसके बाद'), ('Catch your breath. After this,', 'थोड़ा रुकिए। अगला है'), then='name', ids=['rest_next', 'rest_next_2', 'rest_next_3'])
v('rest_open', 'Rest of 26 s or more: as it starts', ('Good set. Take rest.', 'बढ़िया सेट। आराम कीजिए।'), ('And rest. You earned it.', 'और आराम। अच्छी मेहनत।'), ('Nice work. Relax now.', 'बहुत अच्छे। अब थोड़ा आराम।'), ('Stop there. Rest.', 'बस। आराम कीजिए।'), ('Well done. Take a break.', 'शाबाश। थोड़ा रुकिए।'))
v('rest_mid', 'Middle of a rest of 40 s or more; one, or two when it is over 70 s', ('Breathe in. And slowly out.', 'लंबी साँस लीजिए। और धीरे से छोड़िए।'), ('Shake out your arms and legs.', 'हाथ-पैर थोड़ा ढीले छोड़िए।'), ('Take a sip of water.', 'एक घूँट पानी पी लीजिए।'), ('Walk around a little. Do not sit.', 'थोड़ा टहलिए। बैठिए मत।'), ('Drop your shoulders. Relax.', 'कंधे ढीले। आराम से।'), ('Take your time. No hurry.', 'आराम से। कोई जल्दी नहीं।'))
a('rest_10', '10 s left in a rest of 26 s or more, unless a name is being said', 'Ten seconds. Come back to position.', 'दस सेकंड और। पोज़िशन में आ जाइए।')
# --- timed moves
v('halfway', 'Middle of a timed move of 40 s or more', ('Half done. Keep going.', 'आधा हो गया। करते रहिए।'), ('Halfway. Same speed.', 'आधा रास्ता पार। यही स्पीड।'), ('Half is over. Stay with it.', 'आधा निकल गया। टिके रहिए।'), ids=['halfway', 'halfway_2', 'halfway_3'])
v('switch_sides', 'Middle of a one-side move', ('Change side.', 'अब दूसरी साइड।'), ('Other side now.', 'साइड बदलिए।'), ids=['switch_sides', 'switch_sides_2'])
v('last_10', '11 s left, timed moves of 45 s or more', ('Ten more seconds.', 'दस सेकंड और।'), ('Last ten seconds. Hold on.', 'आख़िरी दस सेकंड। बस टिके रहिए।'))
a('last_5', '6 s left, timed moves of 30 to 40 s. The 3-2-1 stays with the ticks.', 'Last five seconds!', 'बस पाँच सेकंड और!')
a('count_321', 'Optional: spoken instead of the ticks', 'Three. Two. One.', 'तीन। दो। एक।')
# --- rep sets
a('last_3', 'Three reps left (when counting, instead of the number)', 'Last three!', 'आख़िरी तीन!')
a('last_rep', 'One rep left', 'Last one!', 'बस एक और!')
v('mid_reps', 'About half the reps done, when not counting aloud', ('Half the reps are done.', 'आधे हो गए।'), ('Halfway. Keep the form.', 'आधे निकल गए। फ़ॉर्म सही रखिए।'))
# --- timed test (Peak)
a('test_intro', 'Rest before the timed test', 'Now the timed one. Start steady, finish fast.', 'अब टाइम वाला राउंड है। शुरू में आराम से, आख़िर में तेज़।')
a('test_start', 'Clock starts. Go sound after it.', 'Clock starts now. Go!', 'घड़ी चालू। शुरू!')
a('test_push', 'Test: last move of the last round', 'This is it. Everything you have!', 'बस यही बचा है। पूरा दम!')
a('test_stop', 'Clock stops', 'Stop! Clock stopped.', 'बस! घड़ी रुक गई।')
a('emom_next', 'Every-minute block: every third minute, not each', 'New minute. Go.', 'नया मिनट। शुरू।')
a('min_left', '60 s left in an AMRAP', 'One minute left. Steady.', 'एक मिनट बचा है। आराम से, चलते रहिए।')
a('time_up', 'AMRAP clock ends', 'Time! Stop there.', 'टाइम! बस, रुक जाइए।')
# --- encouragement
v('cheer', 'Middle of a rep set over 25 s, or a timed move over 30 s with no other line. At least 60 s apart.',
  ('Very good. Keep breathing.', 'बहुत बढ़िया। साँस चलती रहे।'), ('Yes, like that.', 'हाँ, बस ऐसे ही।'), ("Don't rush. Do it properly.", 'जल्दी नहीं। सही से कीजिए।'),
  ('Tired? Slow down a little. That is fine.', 'थकान है? थोड़ा धीरे कर लीजिए।'), ('Come on, few more.', 'चलिए, थोड़ा और।'), ('Looking strong. Carry on.', 'दम है! लगे रहिए।'),
  ('One at a time. You can do it.', 'एक-एक करके। हो जाएगा।'), ('Shabash! Keep it up.', 'शाबाश! ऐसे ही चलिए।', f'{SH}! Keep it up.'), ('Good. Nice and steady.', 'अच्छा है। आराम से, एक जैसी स्पीड।'), ('Almost there.', 'बस, होने ही वाला है।'))
# --- rounds
for n, en, hi in ((1, 'Round one. Start easy.', 'पहला राउंड। आराम से शुरू कीजिए।'), (2, 'Round two. Now find your speed.', 'दूसरा राउंड। अब अपनी स्पीड पकड़िए।'), (3, 'Round three. Stay strong.', 'तीसरा राउंड। दम बनाए रखिए।'),
                  (4, 'Round four. Keep your form.', 'चौथा राउंड। फ़ॉर्म सही रखिए।'), (5, 'Round five. Keep breathing.', 'पाँचवाँ राउंड। साँस चलती रहे।'), (6, 'Round six. One step at a time.', 'छठा राउंड। एक-एक करके।')):
    a(f'round_{n}', f'Round {n} starts (use round_final when it is the last)', en, hi, group='round')
v('round_new', 'Round 7 and later, or a new AMRAP loop', ('New round. Same speed, good form.', 'नया राउंड। वही स्पीड, सही फ़ॉर्म।'), ('Next round. Going well.', 'अगला राउंड। बढ़िया चल रहा है।'), ('One more round. Come, start.', 'एक और राउंड। चलिए, शुरू।'), ids=['round_a', 'round_b', 'round_c'])
v('round_final', 'Last round', ('Last round! Give your best.', 'आख़िरी राउंड! पूरा दम लगाइए।'), ('Final round. Finish strong.', 'बस ये राउंड और। दम से ख़त्म करते हैं।'), ids=['round_final', 'round_final_2'])
a('last_set', 'Last set of a strength move', 'Last set.', 'आख़िरी सेट।')
a('last_move', 'Last move before the cool-down', 'Last move. Finish strong!', 'आख़िरी एक्सरसाइज़। दम से पूरा कीजिए!')
a('last_one', 'Last step of the whole session (usually a stretch, so calm)', 'This is the last one.', 'बस, ये आख़िरी है।')
# --- pause, skip, finish
a('paused', 'Pause tapped', 'Paused. Take your time.', 'ठीक है, थोड़ा रुकते हैं।')
v('resume', 'Resumed', ('Okay, back to it.', 'चलिए, फिर से शुरू।'), ('Ready? Carry on.', 'तैयार? आगे बढ़ते हैं।'), ids=['resume', 'resume_2'])
a('skipped', 'Move skipped', 'No problem. Next one.', 'कोई बात नहीं। अगला करते हैं।')
v('done', 'Workout complete', ('Shabash! Workout complete.', 'शाबाश! आज का वर्कआउट पूरा हुआ।', f'{SH}! Workout complete.'), ('Shabash! You finished it. See you next time.', 'शाबाश! पूरा कर लिया। अगली बार फिर मिलते हैं।', f'{SH}! You finished it. See you next time.'), ('That is it for today. Shabash!', 'बस, आज के लिए इतना ही। शाबाश!', f'That is it for today. {SH}!'), ids=['done', 'done_2', 'done_3'])
a('done_part', 'Stopped early', 'Good that you came today. Rest well.', 'आज शुरू किया, यही बड़ी बात है। अब आराम कीजिए।')

# --- numbers
EN1 = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split()
TENS = {2:'twenty',3:'thirty',4:'forty',5:'fifty',6:'sixty',7:'seventy',8:'eighty',9:'ninety'}
def en_n(n): return EN1[n] if n < 20 else (TENS[n//10] + ('-' + EN1[n%10] if n%10 else '')) if n < 100 else 'one hundred' + (' ' + en_n(n-100) if n > 100 else '')
HI = dict(enumerate('शून्य एक दो तीन चार पाँच छह सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस बीस इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस तीस इकतीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस चालीस'.split()))
HI.update({45:'पैंतालीस',50:'पचास',55:'पचपन',60:'साठ',65:'पैंसठ',70:'सत्तर',75:'पचहत्तर',80:'अस्सी',85:'पचासी',90:'नब्बे',95:'पंचानवे',100:'सौ',105:'एक सौ पाँच',110:'एक सौ दस',115:'एक सौ पंद्रह',120:'एक सौ बीस'})
for n in range(1, 31): a(f'num_{n}', 'Counting reps aloud', en_n(n).capitalize(), HI[n], en_n(n).capitalize() + '.', HI[n] + '।', group='num')
for n in range(3, 41): a(f'reps_{n}', 'After the name', f'{en_n(n).capitalize()} reps', f'{HI[n]} बार', f'{en_n(n).capitalize()} reps.', f'{HI[n]} बार।', group='reps')
for n in range(10, 121, 5): a(f'secs_{n}', 'After the name', f'{en_n(n).capitalize()} seconds', f'{HI[n]} सेकंड', f'{en_n(n).capitalize()} seconds.', f'{HI[n]} सेकंड।', group='secs')

# --- moves: (id, English name, Hindi name, English cue, Hindi cue, engine spellings of the names)
X = [
('march','Spot marching','जगह पर मार्च','Knees up, swing your arms.','घुटने ऊपर, हाथ चलाते रहिए।'),
('arm_circles','Arm circles','हाथ घुमाना','Big, slow circles.','बड़े-बड़े गोले, धीरे-धीरे।'),
('side_bend','Side bends','बगल में झुकना','One arm up, bend to the side.','एक हाथ ऊपर, और बगल में झुकिए।'),
('torso_twist','Standing twists','कमर घुमाना','Feet still. Turn left and right.','पैर वहीं रहें। दाएँ-बाएँ घूमिए।'),
('cat_cow','Cat cow','मार्जरी आसन','Back up, then back down. Slowly.','पीठ ऊपर, फिर नीचे। धीरे-धीरे।'),
('jumping_jacks','Jumping jacks','जंपिंग जैक','Land softly, on your toes.','पंजों पर, हल्के से उतरिए।'),
('step_jacks','Step jacks','स्टेप जैक','No jumping. Step out, arms up.','कूदना नहीं है। पैर बाहर, हाथ ऊपर।'),
('high_knees','High knees','हाई नीज़','Knees up to your waist.','घुटने कमर तक लाइए।'),
('knee_drive','Marching knee drives','घुटना-कोहनी मार्च','Knee to the opposite elbow.','घुटना उल्टी कोहनी से मिलाइए।'),
('skipping','Invisible rope','बिना रस्सी की रस्सी कूद','Small jumps. Stay on your toes.','छोटे-छोटे जंप, पंजों पर।'),
('mountain_climbers','Mountain climbers','माउंटेन क्लाइंबर','Hips level with shoulders.','कूल्हे कंधों की सीध में।'),
('burpee','Burpees','बर्पी','Down, chest to floor, and jump up.','नीचे, सीना ज़मीन पर, फिर ऊपर जंप।'),
('sprawl','Sprawls, no jump','स्प्रॉल, बिना कूद','Step back, step in, stand up.','पैर पीछे, पैर आगे, और खड़े हो जाइए।'),
('shadow_boxing','Shadow boxing','शैडो बॉक्सिंग','Hands up. Fast punches.','हाथ ऊपर। तेज़-तेज़ पंच।'),
('chair_sit_stand','Chair squat','कुर्सी स्क्वैट','Sit, and stand up without hands.','बैठिए, और बिना हाथ लगाए उठिए।'),
('squat','Air squats','स्क्वैट','Chest up. Whole foot down.','सीना ऊपर। पूरा पैर ज़मीन पर।'),
('lunge','Lunges','लंजेस','Big step. Both knees bend.','बड़ा क़दम। दोनों घुटने मोड़िए।'),
('jump_squat','Jump squats','जंप स्क्वैट','Jump up, land softly.','ऊपर कूदिए, हल्के से उतरिए।'),
('cossack_squat','Cossack squats','कोसैक स्क्वैट','Sit on one leg. Other leg straight.','एक पैर पर बैठिए, दूसरा सीधा।'),
('pistol_squat','Pistol squats','पिस्टल स्क्वैट','One leg. Go down slowly.','एक पैर पर। धीरे-धीरे नीचे।'),
('tempo_squat','Tempo squats','टेम्पो स्क्वैट','Three seconds down. Hold. Then up.','तीन सेकंड में नीचे। रुकिए। फिर ऊपर।'),
('hindu_squat','Desi baithak','देसी बैठक','On your toes. Only as low as you can control.','पंजों पर। उतना ही नीचे, जितना सँभले।'),
('split_squat','Split squats','स्प्लिट स्क्वैट','Back knee straight down.','पीछे वाला घुटना सीधा नीचे।'),
('glute_bridge','Glute bridge','ग्लूट ब्रिज','Hips up, and squeeze.','कूल्हे ऊपर, और कस लीजिए।'),
('wall_sit','Wall sit','वॉल सिट','Back flat on the wall. Hold.','पीठ दीवार से लगी रहे। रुके रहिए।'),
('calf_raise','Calf raises','काफ़ रेज़','Up on your toes. Down slowly.','पंजों पर ऊपर। धीरे से नीचे।'),
('hamstring_walkout','Walkouts','वॉकआउट','Walk out on your hands, and come back.','हाथों से आगे चलिए, फिर वापस।'),
('wall_pushup','Wall push-ups','दीवार पुश-अप','Body straight. Chest to the wall.','शरीर सीधा। सीना दीवार तक।'),
('incline_pushup','Incline push-ups','इन्क्लाइन पुश-अप','Body straight. Chest to the edge.','शरीर सीधा। सीना किनारे तक।'),
('knee_pushup','Knee push-ups','घुटनों वाले पुश-अप','Knees down. Chest to the floor.','घुटने नीचे। सीना ज़मीन तक।'),
('pushup','Push-ups','पुश-अप','Body straight. Chest to the floor.','शरीर सीधा। सीना ज़मीन तक।'),
('diamond_pushup','Diamond push-ups','डायमंड पुश-अप','Hands together, elbows close.','दोनों हाथ साथ, कोहनियाँ पास।'),
('decline_pushup','Decline push-ups','डिक्लाइन पुश-अप','Feet on the chair. Stomach tight.','पैर कुर्सी पर। पेट टाइट।'),
('pike_pushup','Pike push-ups','पाइक पुश-अप','Hips high. Lower your head slowly.','कूल्हे ऊपर। सिर धीरे-धीरे नीचे।'),
('hindu_pushup','Desi dand','देसी दंड','Chest down, forward, and look up.','सीना नीचे से आगे, और ऊपर देखिए।'),
('shoulder_taps','Shoulder taps','शोल्डर टैप','Touch your shoulder. Hips still.','कंधा छुइए। कमर हिले नहीं।'),
('crunch','Crunches','क्रंचेस','Lift your shoulders, not your neck.','कंधे उठाइए, गर्दन मत खींचिए।'),
('leg_raise','Leg raises','लेग रेज़','Lower back down. Legs down slowly.','कमर ज़मीन पर। पैर धीरे-धीरे नीचे।'),
('plank','Plank','प्लैंक','Straight line. Stomach tight.','शरीर सीधा। पेट टाइट।'),
('jackknife','Jackknives','जैकनाइफ़','Hands and feet meet on top.','हाथ और पैर ऊपर मिलाइए।'),
('hollow_hold','Hollow hold','हॉलो होल्ड','Lower back stays on the floor.','कमर ज़मीन से लगी रहे।'),
('v_up','V-ups','वी-अप','Up, and touch your toes.','ऊपर आइए, पंजे छुइए।'),
('superman','Superman','सुपरमैन','Chest and legs up. Hold one second.','सीना और पैर ऊपर। एक सेकंड रुकिए।'),
('bird_dog','Bird dog','बर्ड डॉग','One arm, opposite leg. Stretch long.','एक हाथ, उल्टा पैर। पूरा सीधा।'),
('forward_fold','Forward fold','आगे झुकना','Bend forward. Leave your neck loose.','आगे झुकिए। गर्दन ढीली छोड़िए।'),
('cobra','Cobra stretch','भुजंगासन','Lift your chest, gently.','सीना उठाइए, आराम से।'),
('child_pose','Child pose','बालासन','Sit back, arms in front. Relax.','पीछे बैठिए, हाथ आगे। आराम।'),
('downdog','Downward dog','अधोमुख श्वानासन','Hips up. Press your heels down.','कूल्हे ऊपर। एड़ियाँ नीचे दबाइए।'),
('overhead_stretch','Overhead stretch','ताड़ासन','Both arms up. Stretch fully.','दोनों हाथ ऊपर। पूरा खिंचिए।'),
('breathing','Deep breathing','गहरी साँस','Breathe in. And slowly out.','साँस अंदर। और धीरे से बाहर।'),
]
PU='[[पुश-अप|pˈʊʃˌʌp]]'
SQ='[[स्क्वैट|skwˈɛːʈ]]'
SAY = { # id: (English for the engine, Hindi for the engine)
 'hindu_squat': ('[[Desi|dˈeɪsi]] [[baithak|bˈɛːtʌk]]', None), 'hindu_pushup': ('[[Desi|dˈeɪsi]] [[dand|dˈʌnd]]', None),
}
for id, en, hi, cen, chi in X:
    s = SAY.get(id, (None, None))
    shi = (s[1] or hi).replace('पुश-अप', PU).replace('स्क्वैट', SQ)
    a('ex_' + id, 'Name: after ready, next_is, rest_next, or at the start when there was no rest', en, hi, (s[0] or en) + '.', shi + '।', group='name')
for id, en, hi, cen, chi in X:
    a('cue_' + id, 'First set of this move in the workout, as the work starts (instead of go)', cen, chi, group='cue')
BY = {l['id']: l for l in L}
assert len(BY) == len(L)
# a lead-in that runs into a name ends on a comma, so the voice stays up
for l in L:
    if l['then'] == 'name':
        for k in ('say_en', 'say_hi'): l[k] = l[k].rstrip(',') + ','
if __name__ == '__main__':
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    out = []
    for l in L:
        o = dict(id=l['id'], when=l['when'], group=l['group'], en=l['en'], hi=l['hi'])
        if l['then']: o['then'] = l['then']
        if l['say_en'] != l['en']: o['enSay'] = l['say_en']
        if l['say_hi'] != l['hi']: o['hiSay'] = l['say_hi']
        out.append(o)
    open(f'{root}/script.json', 'w').write('[\n' + ',\n'.join(json.dumps(o, ensure_ascii=False) for o in out) + '\n]\n')
    q = lambda t: t.replace('|', '\\|')
    with open(f'{root}/SCRIPT.md', 'w') as f:
        f.write('# OjasFit coach script\n\nMade from tools/lines.py. "Engine" is filled in only where the engine is given different text.\n\n| id | when | English | Hindi | Engine (en) | Engine (hi) |\n|---|---|---|---|---|---|\n')
        for o in out: f.write(f"| {o['id']} | {o['when']} | {o['en']} | {o['hi']} | {q(o.get('enSay',''))} | {q(o.get('hiSay',''))} |\n")
    from collections import Counter
    print(len(L), 'lines', dict(Counter(l['group'] for l in L)))
