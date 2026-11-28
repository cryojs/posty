"""Result cards for the VoiceOS notch ("glance" cards).

A tool result can carry a small card under `_voiceos_glance`; VoiceOS draws it
and strips it before its agent reads the rest. 1-3 blocks per card. Shapes:
https://docs.voiceos.com/integrations/reference/glance-blocks
"""

GLANCE = '_voiceos_glance'


def _clip(text, n):
    text = str(text)
    return text if len(text) <= n else text[:n - 1] + '…'


def header(title, trailing=None, icon=None):
    block = {'type': 'header', 'title': _clip(title, 60)}
    if trailing:
        block['trailing'] = _clip(trailing, 40)
    if icon:
        block['icon'] = icon
    return block


def stats(*items):
    """items: (label, value[, tone]) with tone 'neutral' | 'good' | 'bad'."""
    out = []
    for item in items[:3]:
        label, value, *tone = item
        stat = {'label': _clip(label, 48), 'value': _clip(value, 20)}
        if tone:
            stat['tone'] = tone[0]
        out.append(stat)
    return {'type': 'stats', 'items': out}


def key_value(*pairs):
    return {'type': 'keyValue', 'pairs': [[_clip(k, 32), _clip(v, 64)] for k, v in pairs[:5]]}


def rows(items, head=None):
    block = {'type': 'list', 'rows': [{'title': _clip(t, 60), **({'subtitle': _clip(s, 60)} if s else {})}
                                      for t, s in items[:6]]}
    if head:
        block['header'] = _clip(head, 60)
    return block


def badges(*items):
    return {'type': 'badges', 'items': [{'text': _clip(t, 24), 'tone': tone} for t, tone in items[:3]]}


def card(*blocks):
    return {GLANCE: {'blocks': [b for b in blocks if b][:3]}}
