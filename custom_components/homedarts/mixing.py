"""Puts a call and what sounds behind it into one file for a speaker.

Every play costs a speaker its whole delay again, so a call of several sounds, the crowd
behind it and the sound of a film come as one. The page does the same for itself in the
browser, see caller-voice.js, and both sound alike: the same pauses, the same loudness,
and what sounds behind the caller gets quiet while he speaks.

Everything here is numbers: samples of 16 bits, one channel, RATE of them in a second.
It runs beside the event loop, but Python does one thing at a time: whatever goes through
many samples does so in pieces, and lets everybody else have a turn after each of them.
"""

from __future__ import annotations

import io
import math
import time
import wave
from array import array
from collections.abc import Iterable, Iterator, Sequence
from dataclasses import dataclass
from itertools import pairwise

RATE = 44_100
_FULL = 32_767
# Whatever is quieter than a hundredth of the loudest tone is silence, and the seconds
# kept of it, so that no consonant is cut off.
_SILENCE = 0.01
_KEEP_BEFORE = 0.01
_KEEP_AFTER = 0.04
# How loud an engine speaks, as the root mean square, and how loud anything may get.
_LOUDNESS = 0.12
_LOUDEST = 0.98
# How much of a sound is left while the caller speaks, and the milliseconds in which it
# gets quiet before the first word, stays so after the last one and comes back.
_BEHIND = 0.2
_BEFORE, _HOLD, _BACK = 320, 120, 580
# A sound that is cut off fades within so many milliseconds, as at the desk of the page.
_FADE = 600
# A gain that changes does so in steps of so many samples, which nobody hears.
_STEP = 64
# So many samples are done at once, in less than a millisecond, also on a small computer.
_PIECE = 2048
# No play is longer, in milliseconds: a film stays no longer on the screen, either.
LONGEST = 20_000

type Samples = array[int]


@dataclass(frozen=True)
class Voice:
    """A part of what the caller says, the milliseconds of silence after it, and how loud
    it is."""

    samples: Samples
    rest: int = 0
    volume: float = 1


@dataclass(frozen=True)
class Behind:
    """A sound behind the caller: how loud, from which millisecond on, or from the end of
    a part of the voice, counted from 1, and so many milliseconds later; and after how
    many it has faded out, None for one that sounds to its end."""

    samples: Samples
    volume: float = 1
    at: int = 0
    after: int | None = None
    lasts: int | None = None

    @property
    def heard(self) -> int:
        """How many of its samples are heard."""
        most = len(self.samples)
        return most if self.lasts is None else min(most, _count(self.lasts))


@dataclass(frozen=True)
class Mix:
    """A play: its samples, after how many milliseconds each part of the voice is over,
    and after how many the caller is done."""

    samples: Samples
    said: list[int]
    spoken: int

    @property
    def length(self) -> int:
        return milliseconds(len(self.samples))


def milliseconds(samples: int) -> int:
    return round(samples * 1000 / RATE)


def _count(ms: float) -> int:
    return round(ms * RATE / 1000)


def silence(ms: float) -> Samples:
    return array("h", bytes(2 * _count(ms)))


def _pieces(begin: int, end: int) -> Iterator[tuple[int, int]]:
    for at in range(begin, end, _PIECE):
        yield at, min(end, at + _PIECE)
        time.sleep(0)


def _peak(samples: array[int]) -> int:
    """How far the loudest tone goes from silence."""
    pieces = (samples[at:end] for at, end in _pieces(0, len(samples)))
    return max((max(max(one), -min(one)) for one in pieces), default=0)


def _scaled(samples: array[int], gain: float) -> Samples:
    scaled: Samples = array("h")
    for at, end in _pieces(0, len(samples)):
        piece = samples[at:end]
        scaled.extend(
            array("h", piece if gain == 1 else [int(value * gain) for value in piece])
        )
    return scaled


def shaped(samples: Samples, *, even: bool) -> Samples:
    """A sound from its first tone to its last, as loud as every other one if `even`: an
    engine says one word louder than the next."""
    peak = _peak(samples)
    if not peak:
        return array("h")
    quiet = peak * _SILENCE
    first = next(index for index, value in enumerate(samples) if abs(value) > quiet)
    last = len(samples) - next(
        index for index, value in enumerate(reversed(samples)) if abs(value) > quiet
    )
    before, after = _count(_KEEP_BEFORE * 1000), _count(_KEEP_AFTER * 1000)
    kept = samples[max(0, first - before) : last + after]
    if not even:
        return kept
    pieces = (samples[at:end] for at, end in _pieces(first, last))
    mean = math.sqrt(sum(math.sumprod(one, one) for one in pieces) / (last - first))
    return _scaled(kept, min(_LOUDNESS * _FULL / mean, _LOUDEST * _FULL / peak))


def mixed(
    voice: Sequence[Voice], sounds: Iterable[Behind], lead: int = 0, voice_at: int = 0
) -> Mix:
    """The parts of the voice one after the other, the first one at `voice_at`, and the
    sounds behind them, all of it after `lead` milliseconds of silence."""
    most = _count(LONGEST)
    spoken: Samples = array("h")
    spans: list[tuple[int, int]] = []
    rest = voice_at
    for part in voice:
        spoken.extend(silence(rest))
        spans.append((len(spoken), len(spoken) + len(part.samples)))
        spoken.extend(_scaled(part.samples, part.volume))
        rest = part.rest
    done = len(spoken)
    behind = [
        (sound, _count(sound.at) + (spans[sound.after - 1][1] if sound.after else 0))
        for sound in sounds
    ]
    alone = behind[0] if len(behind) == 1 and not spans else None
    if alone and alone[0].lasts is None and _ends(*alone) <= most:
        spoken = _alone(*alone)
    elif behind:
        spoken = _together(spoken, spans, behind)
    del spoken[most:]
    start = silence(lead)
    start.extend(spoken)
    said = [lead + milliseconds(min(end, len(spoken))) for _, end in spans]
    return Mix(start, said, lead + milliseconds(min(done, len(spoken))))


def _ends(sound: Behind, at: int) -> int:
    return at + sound.heard


def _alone(sound: Behind, at: int) -> Samples:
    """A whole sound without a word: nothing to mix."""
    alone = array("h", bytes(2 * at))
    alone.extend(_scaled(sound.samples, sound.volume))
    return alone


def _together(
    spoken: Samples, spans: list[tuple[int, int]], behind: list[tuple[Behind, int]]
) -> Samples:
    most = _count(LONGEST)
    end = min(most, max(len(spoken), *(_ends(one, at) for one, at in behind)))
    total = array("i", bytes(4 * end))
    for begin, until in _pieces(0, min(end, len(spoken))):
        total[begin:until] = array("i", spoken[begin:until])
    points = _quiet(spans)
    for sound, at in behind:
        stop = min(end, _ends(sound, at))
        cut = stop - at < len(sound.samples)
        for begin, until, gain in _steps(points, at, stop, _count(_FADE) if cut else 0):
            part, there = sound.samples[begin - at : until - at], total[begin:until]
            gain *= sound.volume
            if gain == 1 and not any(there):
                # Most of a film, without a word over it.
                total[begin:until] = array("i", part)
                continue
            total[begin:until] = array(
                "i",
                [
                    one + int(other * gain)
                    for one, other in zip(there, part, strict=True)
                ],
            )
    # A film may be as loud as it can be, and the voice comes on top of it.
    peak = _peak(total)
    return _scaled(total, _LOUDEST * _FULL / peak if peak > _FULL else 1)


def _quiet(spans: list[tuple[int, int]]) -> list[tuple[int, float]]:
    """How loud the sounds are behind the voice, as the corners of a line. They stay
    quiet between two parts that follow each other closely."""
    joined: list[list[int]] = []
    for begin, end in spans:
        if joined and begin - joined[-1][1] < _count(_BEFORE + _HOLD + _BACK):
            joined[-1][1] = end
        else:
            joined.append([begin, end])
    points: list[tuple[int, float]] = []
    for begin, end in joined:
        held = end + _count(_HOLD)
        points += [(begin - _count(_BEFORE), 1), (begin, _BEHIND)]
        points += [(held, _BEHIND), (held + _count(_BACK), 1)]
    return points


def _steps(
    points: list[tuple[int, float]], begin: int, end: int, fade: int
) -> Iterable[tuple[int, int, float]]:
    """The gains between two samples, each with where it begins and ends: a long part
    where nothing changes, and short steps where it does."""
    corners = sorted({begin, end, max(begin, end - fade), *(at for at, _ in points)})
    for start, stop in pairwise(corners):
        if start < begin or stop > end:
            continue
        falls = bool(fade) and stop > end - fade
        steady = not falls and _gain(points, start) == _gain(points, stop)
        width = _PIECE if steady else _STEP
        for first, last in _pieces(start, stop):
            for at in range(first, last, width):
                left = (end - at) / fade if falls else 1
                yield at, min(last, at + width), _gain(points, at) * left


def _gain(points: list[tuple[int, float]], at: int) -> float:
    """How loud the sounds are at a sample, on the line between two corners."""
    before = (at, 1.0)
    for point, gain in points:
        if point > at:
            share = (at - before[0]) / (point - before[0]) if point > before[0] else 0
            return before[1] + (gain - before[1]) * share
        before = (point, gain)
    return before[1]


def beeps(count: int, apart: int) -> list[Voice]:
    """Short high tones, one every so many milliseconds, to tap along with."""
    long = _count(90)
    soft = _count(5)
    tone = array(
        "h",
        [
            int(
                0.5
                * _FULL
                * min(1, index / soft, (long - index) / soft)
                * math.sin(math.tau * 1000 * index / RATE)
            )
            for index in range(long)
        ],
    )
    return [Voice(tone, apart - milliseconds(long))] * count


def wav(samples: Samples) -> bytes:
    """The samples as a file that every speaker plays."""
    file = io.BytesIO()
    with wave.open(file, "wb") as sound:
        sound.setnchannels(1)
        sound.setsampwidth(2)
        sound.setframerate(RATE)
        sound.writeframes(samples.tobytes())
    return file.getvalue()
