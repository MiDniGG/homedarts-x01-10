"""Takes everything out of a sound that is no sound, before somebody shares it.

A recording says more than its words: programs write the name of whoever is logged in, the
folder on their disk and the day into the file, where nobody sees it. So a clean sound is
built anew from what a player needs, the frames of an MP3 file or the samples of a WAV file,
and whatever else is in the file stays behind, also what no list of tags knows of. A file
that can't be read this way isn't shared: OGG has its tags in the middle of what a player
needs, and FLAC doesn't say where its last frame ends.

This file knows nothing of Home Assistant, as voice_package.py.
"""

from __future__ import annotations

import re
import struct

# The kilobits a second and the samples a second of an MP3 file, by the numbers of the heads
# of its frames: MPEG 1 has other ones than MPEG 2 and 2.5.
_RATES_1 = (32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320)
_RATES_2 = (8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160)
_SAMPLES = {3: (44_100, 48_000, 32_000), 2: (22_050, 24_000, 16_000)}
_SAMPLES[0] = (11_025, 12_000, 8_000)
_LAYER_3 = 1
# How the tags begin that a program puts before or behind the frames, and how many bytes the
# oldest of them take, at the end of the file.
_TAG = re.compile(rb"ID3[\x02-\x04]\x00|TAG|APETAGEX|LYRICSBEGIN")
_LAST = 128
_LONGEST = len(b"LYRICSBEGIN")
# The kinds of samples in a WAV file, and the size of the head that says so: whole numbers,
# broken ones, and either of them with a longer head.
_WAVES = {1: 16, 3: 16, 0xFFFE: 40}


def clean_sound(suffix: str, audio: bytes) -> bytes | None:
    """A sound without anything that isn't heard; None for one that can't be cleaned."""
    if suffix == ".mp3":
        return _frames(audio)
    return _samples(audio) if suffix == ".wav" else None


def _frames(audio: bytes) -> bytes | None:
    """The frames of an MP3 file, one behind the other. One that breaks off seems to go on in
    whatever comes behind it. So none counts that has the beginning of a tag in it, or behind
    which nothing begins that belongs into such a file: a frame more or less, which is a
    fortieth of a second, matters to nobody."""
    if audio[-_LAST:].startswith(b"TAG"):
        audio = audio[:-_LAST]
    kept = []
    at = 0
    while 0 <= at < len(audio):
        if audio.startswith(b"ID3", at):
            at += _tags(audio[at : at + 10])
        elif (length := _frame(audio, at)) and _whole(audio, at, at + length):
            kept.append(audio[at : at + length])
            at += length
        else:
            at = _next(audio, at + 1)
    return b"".join(kept) or None


def _whole(audio: bytes, at: int, end: int) -> bool:
    """Whether a frame is nothing but itself, by what is in it and what comes next: another
    frame, also one that breaks off, some tags, or the end of the file."""
    if tag := _TAG.search(audio, at, end + _LONGEST):
        return tag.start() == end and not _ends(audio, end)
    return end == len(audio) or _length(audio, end) > 0


def _ends(audio: bytes, at: int) -> bool:
    """Whether an APE tag ends here rather than begins. Both look the same but for one bit,
    and an older one has only an end: what is before it, and so in the frame, is the tag."""
    kind = audio[at + 23 : at + 24]
    return audio.startswith(b"APETAGEX", at) and not (kind and kind[0] & 0x20)


def _tags(head: bytes) -> int:
    """How long the tags are that begin with this head: their size has seven bits a byte."""
    size = 0
    for byte in head[6:]:
        size = size << 7 | byte & 127
    # Some have their head once more at their end.
    return 10 + size + (10 if len(head) > 5 and head[5] & 16 else 0)


def _frame(audio: bytes, at: int) -> int:
    """How long the frame is that begins here, 0 where none does or where it breaks off."""
    length = _length(audio, at)
    return length if at + length <= len(audio) else 0


def _length(audio: bytes, at: int) -> int:
    """How long the frame says to be that begins here, 0 where none does."""
    head = int.from_bytes(audio[at : at + 4])
    version, layer = head >> 19 & 3, head >> 17 & 3
    rate, samples = head >> 12 & 15, head >> 10 & 3
    if head >> 21 != 0x7FF or layer != _LAYER_3 or version == 1:
        return 0
    if rate in (0, 15) or samples == 3:
        return 0
    first = version == 3
    bits = (_RATES_1 if first else _RATES_2)[rate - 1] * 1000
    length = (144 if first else 72) * bits // _SAMPLES[version][samples]
    return length + (head >> 9 & 1)


def _next(audio: bytes, at: int) -> int:
    """Where the next frame or the next tags begin, -1 without any. Two frames in a row are
    no accident, and neither is one that ends with the file."""
    while (at := audio.find(b"\xff", at)) >= 0:
        length = _frame(audio, at)
        if length and (at + length == len(audio) or _frame(audio, at + length)):
            return at
        at += 1
    return at


def _samples(audio: bytes) -> bytes | None:
    """A WAV file with its samples and what they are, and none of its other parts."""
    if audio[:4] != b"RIFF" or audio[8:12] != b"WAVE":
        return None
    parts: dict[bytes, bytes] = {}
    at = 12
    # The samples come last of what a player needs, and nobody reads on behind them.
    while b"data" not in parts and at + 8 <= len(audio):
        name, size = struct.unpack_from("<4sI", audio, at)
        at += 8
        if at + size > len(audio):
            # One that breaks off, or that doesn't know its own size: the rest may be anything.
            return None
        parts.setdefault(name, audio[at : at + size])
        # Every part begins at an even byte.
        at += size + size % 2
    head, sound = parts.get(b"fmt ", b""), parts.get(b"data", b"")
    needed = _WAVES.get(int.from_bytes(head[:2], "little"))
    if needed is None or len(head) < needed or not sound:
        return None
    body = b"WAVE"
    for name, part in ((b"fmt ", head[:needed]), (b"data", sound)):
        body += name + struct.pack("<I", len(part)) + part + bytes(len(part) % 2)
    return b"RIFF" + struct.pack("<I", len(body)) + body
