"""A pretend drone, so tests run without the simulator."""
import math
import queue
from types import SimpleNamespace

from api.mavlink.link import MODE_NUMBERS, mav

ACCEPTED = mav.MAV_RESULT_ACCEPTED


class FakeDrone:
    """Answers like ArduPilot. It climbs at once, but only reaches a target if `moves` is true."""

    target_system = target_component = 1

    def __init__(self):
        self.mav = self
        self.inbox = queue.Queue()
        self.sent = []       # command numbers and "target", in order
        self.targets = []    # (x, y, z, type_mask)
        self.results = {}    # command: result to answer with. None means stay silent
        self.arm_refusals = 0
        self.mode, self.armed, self.moves, self.alive = "STABILIZE", False, True, True
        self.position = (0.0, 0.0, 0.0)
        self.battery = 90
        self.heading = 0
        self.speed = 0.0
        self.params = {}

    def say(self, kind, **fields):
        self.inbox.put(SimpleNamespace(get_type=lambda: kind, get_srcComponent=lambda: 1, **fields))

    def report(self):
        self.say("HEARTBEAT", custom_mode=MODE_NUMBERS[self.mode], base_mode=128 if self.armed else 0)
        x, y, z = self.position
        self.say("LOCAL_POSITION_NED", x=x, y=y, z=z)
        self.say("EXTENDED_SYS_STATE", landed_state=1 if z > -0.5 else 2)
        self.say("VFR_HUD", heading=self.heading, groundspeed=self.speed)
        self.say("SYS_STATUS", battery_remaining=self.battery)

    def recv_match(self, blocking, timeout):
        try:
            return self.inbox.get(timeout=0.02)
        except queue.Empty:
            if self.alive:
                self.report()
            return None

    def close(self):
        pass

    def command_long_send(self, system, component, command, attempt, *p):
        self.sent.append(command)
        result = self.results.get(command, ACCEPTED)
        if command == mav.MAV_CMD_COMPONENT_ARM_DISARM and self.arm_refusals:
            self.arm_refusals -= 1
            result = mav.MAV_RESULT_FAILED
        if result is None:
            return
        if result == ACCEPTED:
            if command == mav.MAV_CMD_DO_SET_MODE:
                self.mode = next(n for n, number in MODE_NUMBERS.items() if number == p[1])
                if self.mode == "RTL":
                    self.position, self.armed = (0.0, 0.0, 0.0), False
            elif command == mav.MAV_CMD_COMPONENT_ARM_DISARM:
                self.armed = True
            elif command == mav.MAV_CMD_NAV_TAKEOFF:
                self.position = (0.0, 0.0, -p[6])
        self.say("COMMAND_ACK", command=command, result=result)

    def param_set_send(self, system, component, name, value, kind):
        self.sent.append("param")
        self.params[name.decode()] = value
        self.say("PARAM_VALUE", param_id=name.decode(), param_value=value)

    def set_position_target_local_ned_send(self, t, system, component, frame, mask, x, y, z, *rest):
        self.sent.append("target")
        self.targets.append((x, y, z, mask))
        if self.moves:
            self.position = (x, y, z)
            if not mask & mav.POSITION_TARGET_TYPEMASK_YAW_IGNORE:
                self.heading = round(math.degrees(rest[6]))
