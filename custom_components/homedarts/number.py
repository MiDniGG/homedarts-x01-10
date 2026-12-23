"""The pause that ends a session, the daily goal and the practice match format.

Also the start scores of the players, the round limit of X01, the rounds of
Count-Up, the groups of a tournament and who goes on, its matches as the best
of a number of legs and the points of its tables, the pause between
tournament matches and the bot.
"""

from homeassistant.components.number import NumberDeviceClass, NumberEntity, NumberMode
from homeassistant.const import EntityCategory, UnitOfTime
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from .bot import MAX_DELAY, MAX_LEVEL, MIN_LEVEL, valid_level
from .const import DOMAIN
from .entity import AutodartsStoredEntity
from .games_coordinator import AutodartsGamesCoordinator
from .party import GOTCHA_TARGETS, MAX_ROUNDS
from .practice import (
    MAX_LEGS,
    MAX_PLAYERS,
    MAX_SETS,
    MAX_START,
    NAME_SLOTS,
    PLAYER_LIMIT,
    ROUND_LIMIT,
    PracticeGame,
    valid_start,
)
from .records import DAILY_GOAL_MAX
from .runtime import AutodartsConfigEntry
from .tournament import (
    MAX_ADVANCE,
    MAX_BEST_OF,
    MAX_GROUPS,
    MAX_PAUSE,
    MAX_POINTS,
    MAX_SUMMARY,
    MIN_BEST_OF,
    MIN_GROUPS,
    POINTS,
)
from .training import IDLE_MINUTES_MAX

PARALLEL_UPDATES = 0

# Practice setting -> largest value. A change of a setting starts a new match.
PRACTICE_NUMBERS = {
    "practice_players": NAME_SLOTS,
    "practice_legs": MAX_LEGS,
    "practice_sets": MAX_SETS,
}


async def async_setup_entry(
    hass: HomeAssistant,
    entry: AutodartsConfigEntry,
    async_add_entities: AddConfigEntryEntitiesCallback,
) -> None:
    coordinator = entry.runtime_data.local
    async_add_entities(
        [
            AutodartsIdleTimeout(coordinator),
            AutodartsDailyGoal(coordinator),
            *(AutodartsPracticeNumber(coordinator, key) for key in PRACTICE_NUMBERS),
            *(AutodartsStartScore(coordinator, index) for index in range(MAX_PLAYERS)),
            AutodartsMaxRounds(coordinator),
            AutodartsMaxPlayers(coordinator),
            AutodartsCountUpRounds(coordinator),
            AutodartsGotchaTarget(coordinator),
            AutodartsTournamentGroups(coordinator),
            AutodartsTournamentAdvance(coordinator),
            AutodartsTournamentSeconds(coordinator, "pause"),
            AutodartsTournamentSeconds(coordinator, "summary"),
            AutodartsTournamentBestOf(coordinator),
            *(AutodartsTournamentPoints(coordinator, key) for key in POINTS),
            AutodartsBotLevel(coordinator),
            AutodartsBotDelay(coordinator),
        ]
    )


def _check_seat(practice: PracticeGame, humans: int, level: int) -> None:
    """X01 and the Cricket games take as many players as Practice max players
    sets, party games as many but at least eight, the training games four; the
    bot takes a seat of its own in X01 and the Cricket games."""
    if humans > practice.seats:
        raise ServiceValidationError(
            translation_domain=DOMAIN,
            translation_key="too_many_players",
            translation_placeholders={"count": str(practice.seats)},
        )
    if level and humans >= practice.seats and (practice.game or practice.cricket):
        raise ServiceValidationError(
            translation_domain=DOMAIN, translation_key="bot_seat"
        )


def _unchanged(practice: PracticeGame, value: int, current: int) -> bool:
    """Whether a setting of the match has this value already. Setting it again,
    as an automation or a scene may, leaves the match being played alone; only
    the settings from before a tournament come back with any of them."""
    return value == current and practice.resume is None


class AutodartsIdleTimeout(AutodartsStoredEntity, NumberEntity):
    """Minutes without darts before a session ends; 0 keeps it running."""

    _attr_entity_category = EntityCategory.CONFIG
    _attr_device_class = NumberDeviceClass.DURATION
    _attr_native_unit_of_measurement = UnitOfTime.MINUTES
    _attr_native_min_value = 0
    _attr_native_max_value = IDLE_MINUTES_MAX
    _attr_native_step = 1
    _attr_mode = NumberMode.BOX

    def __init__(self, coordinator: AutodartsGamesCoordinator) -> None:
        super().__init__(coordinator, "training_idle_timeout")

    @property
    def native_value(self) -> int:
        return self.coordinator.games.training.idle_minutes

    async def async_set_native_value(self, value: float) -> None:
        await self.coordinator.async_set_idle_minutes(int(value))


class AutodartsDailyGoal(AutodartsStoredEntity, NumberEntity):
    """Darts to throw every day; 0 sets no goal."""

    _attr_entity_category = EntityCategory.CONFIG
    _attr_native_unit_of_measurement = "darts"
    _attr_native_min_value = 0
    _attr_native_max_value = DAILY_GOAL_MAX
    _attr_native_step = 10
    _attr_mode = NumberMode.BOX

    def __init__(self, coordinator: AutodartsGamesCoordinator) -> None:
        super().__init__(coordinator, "training_daily_goal")

    @property
    def native_value(self) -> int:
        return self.coordinator.games.records.goal

    async def async_set_native_value(self, value: float) -> None:
        await self.coordinator.async_set_daily_goal(int(value))


class AutodartsPracticeNumber(AutodartsStoredEntity, NumberEntity):
    """Players of a practice match, the legs that win a set and the sets that
    win the match."""

    _attr_entity_category = EntityCategory.CONFIG
    _attr_native_min_value = 1
    _attr_native_step = 1
    _attr_mode = NumberMode.BOX

    def __init__(self, coordinator: AutodartsGamesCoordinator, key: str) -> None:
        super().__init__(coordinator, key)
        self._key = key
        self._attr_native_max_value = PRACTICE_NUMBERS[key]

    @property
    def suggested_object_id(self) -> str | None:
        # The legs were called "Practice legs per set" before they became
        # "Practice legs to win a set": a new board gets the entity ID that every
        # board has had, number.<board>_practice_legs_per_set, which automations,
        # dashboards and the documentation name.
        if self._key == "practice_legs":
            return "Practice legs per set"
        return super().suggested_object_id

    @property
    def native_value(self) -> int:
        practice = self.coordinator.games.practice
        if self._key == "practice_players":
            # The bot's seat is not a player's.
            return practice.humans
        return (
            practice.legs_to_win
            if self._key == "practice_legs"
            else practice.sets_to_win
        )

    async def async_set_native_value(self, value: float) -> None:
        practice = self.coordinator.games.practice
        if _unchanged(practice, int(value), self.native_value):
            return
        if self._key == "practice_players":
            _check_seat(practice, int(value), practice.bot_level)
            await self.coordinator.async_set_players(int(value))
        elif self._key == "practice_legs":
            await self.coordinator.async_set_match_format(legs=int(value))
        else:
            await self.coordinator.async_set_match_format(sets=int(value))


class AutodartsStartScore(AutodartsStoredEntity, NumberEntity):
    """A player's own X01 start score for a handicap; 0 plays the game's."""

    _attr_entity_category = EntityCategory.CONFIG
    _attr_native_min_value = 0
    _attr_native_max_value = MAX_START
    _attr_native_step = 1
    _attr_mode = NumberMode.BOX
    # The seat never changes, so the history needs it not.
    _unrecorded_attributes = frozenset({"seat"})

    def __init__(self, coordinator: AutodartsGamesCoordinator, index: int) -> None:
        super().__init__(coordinator, f"practice_start_{index + 1}")
        self._attr_translation_key = "practice_start"
        self._attr_translation_placeholders = {"number": str(index + 1)}
        # The card finds the seat of a start score here, as of a name.
        self._attr_extra_state_attributes = {"seat": index + 1}
        self._index = index

    @property
    def native_value(self) -> int:
        return self.coordinator.games.practice.starts[self._index]

    async def async_set_native_value(self, value: float) -> None:
        start = int(value)
        if not valid_start(start):
            raise ServiceValidationError(
                translation_domain=DOMAIN, translation_key="invalid_start_score"
            )
        practice = self.coordinator.games.practice
        if _unchanged(practice, start, self.native_value):
            return
        starts = list(practice.starts)
        starts[self._index] = start
        if practice.unwinnable(starts):
            raise ServiceValidationError(
                translation_domain=DOMAIN, translation_key="unwinnable_start"
            )
        await self.coordinator.async_set_start_score(self._index, start)


class AutodartsMaxRounds(AutodartsStoredEntity, NumberEntity):
    """The round limit of X01: after it, the lowest score wins the leg; 0 for
    none. A change starts the match anew."""

    _attr_entity_category = EntityCategory.CONFIG
    _attr_native_min_value = 0
    _attr_native_max_value = ROUND_LIMIT
    _attr_native_step = 1
    _attr_mode = NumberMode.BOX

    def __init__(self, coordinator: AutodartsGamesCoordinator) -> None:
        super().__init__(coordinator, "practice_max_rounds")

    @property
    def native_value(self) -> int:
        return self.coordinator.games.practice.max_rounds

    async def async_set_native_value(self, value: float) -> None:
        await self.coordinator.async_set_x01_rule("max_rounds", int(value))


class AutodartsMaxPlayers(AutodartsStoredEntity, NumberEntity):
    """The most players of X01, the Cricket and the party games, the bot's seat
    included; four by default, and party games take at least eight."""

    _attr_entity_category = EntityCategory.CONFIG
    _attr_native_min_value = MAX_PLAYERS
    _attr_native_max_value = PLAYER_LIMIT
    _attr_native_step = 1
    _attr_mode = NumberMode.BOX

    def __init__(self, coordinator: AutodartsGamesCoordinator) -> None:
        super().__init__(coordinator, "practice_max_players")

    @property
    def native_value(self) -> int:
        return self.coordinator.games.practice.max_players

    async def async_set_native_value(self, value: float) -> None:
        await self.coordinator.async_set_max_players(int(value))


class AutodartsCountUpRounds(AutodartsStoredEntity, NumberEntity):
    """Rounds of Count-Up; a change starts a game of Count-Up anew."""

    _attr_entity_category = EntityCategory.CONFIG
    _attr_native_min_value = 1
    _attr_native_max_value = MAX_ROUNDS
    _attr_native_step = 1
    _attr_mode = NumberMode.BOX

    def __init__(self, coordinator: AutodartsGamesCoordinator) -> None:
        super().__init__(coordinator, "practice_count_up_rounds")

    @property
    def native_value(self) -> int:
        return self.coordinator.games.practice.count_up_rounds

    async def async_set_native_value(self, value: float) -> None:
        await self.coordinator.async_set_party_rounds(count_up_rounds=int(value))


class AutodartsGotchaTarget(AutodartsStoredEntity, NumberEntity):
    """The target score of Gotcha; a change starts a game of Gotcha anew."""

    _attr_entity_category = EntityCategory.CONFIG
    _attr_native_min_value = GOTCHA_TARGETS[0]
    _attr_native_max_value = GOTCHA_TARGETS[1]
    _attr_native_step = 1
    _attr_mode = NumberMode.BOX

    def __init__(self, coordinator: AutodartsGamesCoordinator) -> None:
        super().__init__(coordinator, "practice_gotcha_target")

    @property
    def native_value(self) -> int:
        return self.coordinator.games.practice.gotcha_target

    async def async_set_native_value(self, value: float) -> None:
        await self.coordinator.async_set_party_rule("gotcha_target", int(value))


class AutodartsTournamentGroups(AutodartsStoredEntity, NumberEntity):
    """The groups of a tournament of groups with knockout, which the Start
    tournament button and the action without groups of their own make; 0 makes
    groups of about four players.

    There is no single group: 1 steps on in the direction of the change, from
    0 up to 2 and from 2 down to 0.
    """

    _attr_entity_category = EntityCategory.CONFIG
    _attr_native_min_value = 0
    _attr_native_max_value = MAX_GROUPS
    _attr_native_step = 1
    _attr_mode = NumberMode.BOX

    def __init__(self, coordinator: AutodartsGamesCoordinator) -> None:
        super().__init__(coordinator, "tournament_groups")

    @property
    def native_value(self) -> int:
        return self.coordinator.games.tournament.setup.groups

    async def async_set_native_value(self, value: float) -> None:
        groups = int(value)
        if 0 < groups < MIN_GROUPS:
            groups = MIN_GROUPS if groups > self.native_value else 0
        await self.coordinator.async_set_tournament(groups=groups)


class AutodartsTournamentAdvance(AutodartsStoredEntity, NumberEntity):
    """How many players of each group go on into the knockout after the groups,
    fewer than the smallest group has."""

    _attr_entity_category = EntityCategory.CONFIG
    _attr_native_min_value = 1
    _attr_native_max_value = MAX_ADVANCE
    _attr_native_step = 1
    _attr_mode = NumberMode.BOX

    def __init__(self, coordinator: AutodartsGamesCoordinator) -> None:
        super().__init__(coordinator, "tournament_advance")

    @property
    def native_value(self) -> int:
        return self.coordinator.games.tournament.setup.advance

    async def async_set_native_value(self, value: float) -> None:
        await self.coordinator.async_set_tournament(advance=int(value))


class AutodartsTournamentSeconds(AutodartsStoredEntity, NumberEntity):
    """Seconds between two tournament matches: the summary of a match, then the
    pause; a pause of 0 waits for the next match to be started."""

    _attr_entity_category = EntityCategory.CONFIG
    _attr_device_class = NumberDeviceClass.DURATION
    _attr_native_unit_of_measurement = UnitOfTime.SECONDS
    _attr_native_min_value = 0
    _attr_native_step = 1
    _attr_mode = NumberMode.BOX

    def __init__(self, coordinator: AutodartsGamesCoordinator, key: str) -> None:
        super().__init__(coordinator, f"tournament_{key}")
        self._key = key
        self._attr_native_max_value = MAX_PAUSE if key == "pause" else MAX_SUMMARY

    @property
    def native_value(self) -> int:
        value: int = getattr(self.coordinator.games.tournament.setup, self._key)
        return value

    async def async_set_native_value(self, value: float) -> None:
        await self.coordinator.async_set_tournament(**{self._key: int(value)})


class AutodartsTournamentBestOf(AutodartsStoredEntity, NumberEntity):
    """Every match of the next tournament the best of this many legs, without
    sets; 0 plays the legs and sets to win of the practice game. An even number
    lets a match of the round robin or of a group end in a draw.

    There is no best of 1: it steps on in the direction of the change, from 0
    up to 2 and from 2 down to 0.
    """

    _attr_entity_category = EntityCategory.CONFIG
    _attr_native_min_value = 0
    _attr_native_max_value = MAX_BEST_OF
    _attr_native_step = 1
    _attr_mode = NumberMode.BOX

    def __init__(self, coordinator: AutodartsGamesCoordinator) -> None:
        super().__init__(coordinator, "tournament_best_of")

    @property
    def native_value(self) -> int:
        return self.coordinator.games.tournament.setup.best_of

    async def async_set_native_value(self, value: float) -> None:
        legs = int(value)
        if 0 < legs < MIN_BEST_OF:
            legs = MIN_BEST_OF if legs > self.native_value else 0
        await self.coordinator.async_set_tournament(best_of=legs)


class AutodartsTournamentPoints(AutodartsStoredEntity, NumberEntity):
    """The points of a win, a draw or a loss in the table of the round robin
    and in those of the groups."""

    _attr_entity_category = EntityCategory.CONFIG
    _attr_native_min_value = 0
    _attr_native_max_value = MAX_POINTS
    _attr_native_step = 1
    _attr_mode = NumberMode.BOX

    def __init__(self, coordinator: AutodartsGamesCoordinator, key: str) -> None:
        super().__init__(coordinator, f"tournament_{key}")
        self._key = key

    @property
    def native_value(self) -> int:
        value: int = getattr(self.coordinator.games.tournament.setup, self._key)
        return value

    async def async_set_native_value(self, value: float) -> None:
        await self.coordinator.async_set_tournament(**{self._key: int(value)})


class AutodartsBotLevel(AutodartsStoredEntity, NumberEntity):
    """The bot's 3-dart average in X01 and the Cricket games; 0 plays without it.

    There is no level from 1 to 19: such a value steps on to the next level
    in the direction of the change, from 0 up to 20 and from 20 down to 0.
    """

    _attr_entity_category = EntityCategory.CONFIG
    _attr_native_min_value = 0
    _attr_native_max_value = MAX_LEVEL
    _attr_native_step = 1
    _attr_mode = NumberMode.BOX

    def __init__(self, coordinator: AutodartsGamesCoordinator) -> None:
        super().__init__(coordinator, "practice_bot_level")

    @property
    def native_value(self) -> int:
        return self.coordinator.games.practice.bot_level

    async def async_set_native_value(self, value: float) -> None:
        level = int(value)
        practice = self.coordinator.games.practice
        if 0 < level < MIN_LEVEL:
            level = MIN_LEVEL if level > practice.bot_level else 0
        if not valid_level(level):
            raise ServiceValidationError(
                translation_domain=DOMAIN, translation_key="invalid_bot_level"
            )
        _check_seat(practice, practice.humans, level)
        await self.coordinator.async_set_bot(level=level)


class AutodartsBotDelay(AutodartsStoredEntity, NumberEntity):
    """Seconds before each of the bot's darts and before its visit ends."""

    _attr_entity_category = EntityCategory.CONFIG
    _attr_device_class = NumberDeviceClass.DURATION
    _attr_native_unit_of_measurement = UnitOfTime.SECONDS
    _attr_native_min_value = 0
    _attr_native_max_value = MAX_DELAY
    _attr_native_step = 0.5
    _attr_mode = NumberMode.BOX

    def __init__(self, coordinator: AutodartsGamesCoordinator) -> None:
        super().__init__(coordinator, "practice_bot_delay")

    @property
    def native_value(self) -> float:
        return self.coordinator.games.practice.bot_delay

    async def async_set_native_value(self, value: float) -> None:
        await self.coordinator.async_set_bot(delay=float(value))
