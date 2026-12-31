import engine, audio, lines
WORDS = ('name', 'num')   # said after a short sentence and cut out; longer phrases stand alone
def clip(id, voice, lang, speed=1.0):
    l = lines.BY[id]; one = len(engine.plain(l['say_' + lang]).replace('-', ' ').split()) == 1 or 'पुश-अप' == l[lang]
    f = engine.synth_name if l['group'] in WORDS and one else engine.synth_lead if l['then'] else engine.synth
    return audio.finish(*f(l['say_' + lang], voice, lang, speed))
