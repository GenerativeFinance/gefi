"""What a workflow step really executes on a pull request (#968 scope 1, used by workflow_parity.py).

The parity matrix lets a duplicated command leave a workflow once the canonical lanes cover it, so "this command
still runs on pull requests" must mean that it executes there, not that its text is still in the file. Two readings
of the text decide that:

- `on_pull_request(condition)` evaluates an `if:` expression for a passing `pull_request` run with three values:
  True (holds), False (cannot hold) and None (the event does not decide it: matrix filters, inputs, step outputs).
  A pull request fixes `github.event_name` to `pull_request`, `github.ref_type` to `branch` and `github.ref` to
  `refs/pull/<n>/merge`; `always()` and `success()` hold, `failure()` and `cancelled()` do not. `==`, `!=`, `!`,
  `&&`, `||`, parentheses, `startsWith`, `contains` and `fromJSON` are read. `github.head_ref`, `github.base_ref`
  and `github.event.pull_request` are never empty there, and nothing more is known of them. Anything else that
  reads the event or the ref (or cannot be parsed while naming them) is False: the checker then reports the step
  as not running on pull requests instead of guessing that it does.
- `execution(step, shell)` gives each command line of a `run:` step next to what the shell runs of it, in three
  readings (STATES): what surely runs with its failure failing the step; what also runs but whose failure is
  ignored (`|| true`, `|| :`, `|| echo ...`, `|| exit 0`, a substitution in `export`/`local`/`declare`); and what
  may or may not run (inside an `if`/`case` branch, a loop body or a function definition, after `false &&` or
  `||`, after an `exit` that may succeed, every line of a `shell:` other than bash or sh). Comments, here-document
  bodies, here-strings, plain `VAR='...'` assignments and the arguments of `echo`, `printf`, `:` and `true` (also
  as `/bin/echo`, `command echo`, `builtin echo`) are text, so a classified command found only there is printed,
  not run. `executed(step)` is the widest reading alone.

Both read text only. Text handed to another program (`bash -c '...'`, `$CMD`) is not followed: quoted text an
ordinary command receives counts as run, an assignment's value does not. Not read yet, so still counted as runs:
`set +e`, a pipeline without pipefail, a background `&`, `! command`, a failing command before `&&` on a line
that is not the step's last, and `|| true` after a whole `{ ...; }`, `if ... fi` or loop.

Stdlib only, so it runs in every lane.
"""
import json
import re

# What a pull_request event fixes: (leading text that is known, whether that is the whole value).
FIXED = {"github.event_name": ("pull_request", True), "github.ref_type": ("branch", True),
         "github.ref": ("refs/pull/", False), "github.ref_name": ("", False)}


class _Present:
    """A context a pull_request event always fills but whose value is otherwise open: true, and unequal to ''."""

    def __bool__(self):
        return True


PRESENT = _Present()
NON_EMPTY = {"github.head_ref", "github.base_ref", "github.event.pull_request"}
STATUS = {"always": True, "success": True, "failure": False, "cancelled": False}
TOKEN = re.compile(r"\s*(?:'((?:[^']|'')*)'|(&&|\|\||[=!<>]=|[!<>(),])|([^\s'!=<>&|(),]+))")
READS_EVENT = re.compile(r"event_name|github\.ref|github\s*\[", re.I)
PRINTS = {"echo", "printf", ":", "true"}
DECLARES = {"export", "local", "declare", "readonly", "typeset"}  # their arguments are assignments, not commands
CONDITIONS = {"false", "test", "[", "[["}  # a command after `<one of these> &&` may not run
STATES = ("runs", "failure ignored", "undecided shell")  # index: how surely a command runs and fails its step
SHELLS = {"bash", "sh"}  # `shell:` values read as shell text; GitHub runs both with -e
# Shell words and VAR=value assignments that may stand before the command a simple command runs. The three value
# alternatives share no first character, so a line of many quote pairs is read in linear time, not exponential. An
# unterminated quote is not an assignment, so its line counts as running a command.
BEFORE_COMMAND = re.compile(r"""^(?:(?:(?:if|then|else|elif|do|while|until|time|exec|command|builtin|!|\{|\()|[A-Za-z_]\w*=(?:"[^"]*"|'[^']*'|[^\s"'])*)\s+)*""")
ASSIGNMENT = re.compile(r"(?:^|\s)[A-Za-z_]\w*=")
SUBSTITUTION = re.compile(r"\$\(|`")
FUNCTION = re.compile(r"[A-Za-z_][\w:.-]*\(\)$")
HERE_DOCUMENT = re.compile(r"""(?<!<)<<-?\s*(['"]?)(\w+)\1""")


def _truth(value):
    """An operand used as a condition: literal text by emptiness; lists and the fixed contexts are never empty."""
    return value if value is None or isinstance(value, bool) else bool(value)


class _Expression:
    """Recursive descent over one GitHub expression. Operands are True/False/None, literal text, a fromJSON list
    or a FIXED entry; `unread` records that something read the event or ref in a way this could not decide."""

    def __init__(self, tokens):
        self.tokens, self.index, self.unread = tokens, 0, False

    def take(self, *operators):
        kind, value = self.tokens[self.index] if self.index < len(self.tokens) else (None, None)
        if kind != "op" or value not in operators:
            return None
        self.index += 1
        return value

    def expect(self, operator):
        if not self.take(operator):
            raise ValueError(f"expected {operator}")

    def undecided(self, *operands):
        self.unread = self.unread or any(isinstance(operand, tuple) for operand in operands)

    def either(self):
        value = self.both()
        while self.take("||"):
            pair = (_truth(value), _truth(self.both()))
            value = True if True in pair else False if pair == (False, False) else None
        return value

    def both(self):
        value = self.comparison()
        while self.take("&&"):
            pair = (_truth(value), _truth(self.comparison()))
            value = False if False in pair else True if pair == (True, True) else None
        return value

    def comparison(self):
        left = self.unary()
        operator = self.take("==", "!=", "<=", ">=", "<", ">")
        if not operator:
            return left
        right = self.unary()
        equal = self.equal(left, right) if operator in ("==", "!=") else None
        if equal is None:
            self.undecided(left, right)
            return None
        return equal if operator == "==" else not equal

    def unary(self):
        if self.take("!"):
            value = _truth(self.unary())
            return None if value is None else not value
        return self.primary()

    def primary(self):
        if self.index >= len(self.tokens):
            raise ValueError("unexpected end")
        kind, value = self.tokens[self.index]
        self.index += 1
        if kind == "text":
            return value
        if (kind, value) == ("op", "("):
            inner = self.either()
            self.expect(")")
            return inner
        if kind != "name":
            raise ValueError(f"unexpected {value}")
        name = value.lower()  # context and function names ignore case
        if name in NON_EMPTY and not self.take("("):
            return PRESENT
        if not self.take("("):
            return FIXED[name] if name in FIXED else {"true": True, "false": False, "null": False}.get(name)
        arguments = []
        if not self.take(")"):
            arguments.append(self.either())
            while self.take(","):
                arguments.append(self.either())
            self.expect(")")
        value = self.call(name, arguments)
        if value is None:
            self.undecided(*arguments)
        return value

    @staticmethod
    def equal(left, right):
        """left == right on a pull request, None when the event does not decide it. GitHub compares text ignoring case."""
        for one, other in ((left, right), (right, left)):
            if one is PRESENT and other == "":
                return False
            if isinstance(other, str) and isinstance(one, str):
                return one.lower() == other.lower()
            if isinstance(other, str) and isinstance(one, tuple):
                known, whole = one
                return other.lower() == known if whole else None if other.lower().startswith(known) else False
        return None

    @staticmethod
    def call(name, arguments):
        if name in STATUS and not arguments:
            return STATUS[name]
        if name == "fromjson" and len(arguments) == 1 and isinstance(arguments[0], str):
            try:
                parsed = json.loads(arguments[0])
            except ValueError:
                return None
            return [item.lower() for item in parsed] if isinstance(parsed, list) and all(isinstance(item, str) for item in parsed) else None
        if len(arguments) != 2:
            return None
        first, second = arguments
        if name == "startswith" and isinstance(first, tuple) and isinstance(second, str):
            known, whole = first
            return True if known.startswith(second.lower()) else None if not whole and second.lower().startswith(known) else False
        if name == "contains" and isinstance(second, tuple) and second[1] and isinstance(first, (str, list)):
            return second[0] in (first.lower() if isinstance(first, str) else first)
        if name == "contains" and isinstance(first, tuple) and first[1] and isinstance(second, str):
            return second.lower() in first[0]
        return None


def on_pull_request(condition):
    """True, False or None for an `if:` on a passing pull_request run (see the module docstring). No condition holds."""
    if not condition or not condition.strip():
        return True
    text = condition.strip()
    if text.startswith("${{") and text.endswith("}}"):
        text = text[3:-2].strip()
    tokens, end = [], 0
    for match in TOKEN.finditer(text):
        if match.start() != end:
            break
        end = match.end()
        literal, operator, name = match.groups()
        tokens.append(("text", literal.replace("''", "'")) if literal is not None else ("op", operator) if operator else ("name", name))
    expression = _Expression(tokens)
    try:
        if end != len(text):
            raise ValueError("unreadable text")
        value = _truth(expression.either())
        if expression.index != len(tokens):
            raise ValueError("trailing text")
    except ValueError:
        return False if READS_EVENT.search(text) else None
    return False if value is None and expression.unread else value


def _simple_commands(line):
    """(text, operator after it) for each simple command of a shell line, split at `&&`, `||`, `;`, `|` and `&`
    outside quotes. An unquoted `#` that starts a word ends the line."""
    parts, start, quote, index = [], 0, None, 0
    while index < len(line):
        char = line[index]
        if quote:
            if char == "\\" and quote == '"':
                index += 1
            elif char == quote:
                quote = None
        elif char in "'\"":
            quote = char
        elif char == "\\":
            index += 1
        elif char == "#" and (index == 0 or line[index - 1].isspace()):
            line = line[:index]
            break
        elif char in "&|;":
            width = 2 if line[index:index + 2] in ("&&", "||") else 1
            parts.append((line[start:index], line[index:index + width]))
            index = start = index + width
            continue
        index += 1
    parts.append((line[start:], ""))
    return parts


def _here_document(line):
    """The terminator of the here-document a shell line opens, None when it opens none. `<<` inside quotes or
    `(( ))` arithmetic is text or a shift (`n=$((1 << 4))`), and must not hide the commands that follow it."""
    quote, index = None, 0
    while index < len(line):
        char = line[index]
        if char == "\\" and quote != "'":
            index += 1
        elif quote:
            quote = None if char == quote else quote
        elif char in "'\"":
            quote = char
        elif line.startswith("<<", index) and line.count("((", 0, index) <= line.count("))", 0, index):
            opened = HERE_DOCUMENT.match(line, index)
            if opened:
                return opened.group(2)
        index += 1
    return None


def _command_words(text):
    """The words of the command a simple command runs, without the words and assignments before it; the first
    word is a path's last part (`/bin/echo` is `echo`)."""
    words = BEFORE_COMMAND.sub("", text.strip() + " ").split()
    if words:
        words[0] = words[0].rsplit("/", 1)[-1]
    return words


def _without_here_strings(text):
    """A simple command without its here-strings (`<<< word`): their word is input text, not a command."""
    out, quote, index = [], None, 0
    while index < len(text):
        char = text[index]
        if quote or char in "'\"" or char == "\\" or not text.startswith("<<<", index):
            if quote and char == quote:
                quote = None
            elif not quote and char in "'\"":
                quote = char
            elif char == "\\" and quote != "'":
                out.append(text[index:index + 2])
                index += 2
                continue
            out.append(char)
            index += 1
            continue
        index += 3
        while index < len(text) and text[index].isspace():
            index += 1
        while index < len(text) and (quote or not text[index].isspace()):
            char = text[index]
            if char == "\\" and quote != "'":
                index += 1
            elif quote and char == quote:
                quote = None
            elif not quote and char in "'\"":
                quote = char
            index += 1
    return "".join(out)


def _fallback(text):
    """What `A || <text>` does to A's failure, as an index into STATES: ignores it (`true`, `:`, `echo`,
    `exit 0`), keeps it (`false`, `exit`, `exit 1`) or leaves it to a command or group this does not follow."""
    words = _command_words(text)
    if not words or text.strip().startswith(("{", "(")):
        return 2
    exits = words[0] in ("exit", "return")
    if words[0] in PRINTS or (exits and words[1:2] == ["0"]):
        return 1
    if words[0] == "false" or (exits and (len(words) == 1 or (words[1].isdigit() and int(words[1])))):
        return 0
    return 2


class _Shell:
    """Shell control flow across the lines of one run step: open `if`/`while`/`until`/`for`/`case` constructs and
    `{ }` groups (each with whether its body may be skipped), a function definition about to open, and whether an
    `exit` that may succeed has been passed."""

    def __init__(self):
        self.stack, self.function, self.exited = [], False, False

    def conditional(self):
        return self.exited or any(skippable for _, skippable in self.stack)

    def keywords(self, text):
        words = text.split()
        while words:
            word = words[0]
            if word in ("if", "while", "until", "for", "select", "case"):
                self.stack.append([word, word == "case"])
                if word not in ("if", "while", "until"):
                    return
            elif word in ("then", "do", "else", "elif"):
                if self.stack:
                    self.stack[-1][1] = True
            elif word in ("fi", "done", "esac", "}"):
                if self.stack:
                    self.stack.pop()
            elif word == "{":
                self.stack.append([word, self.function])
                self.function = False
            elif word == "function" or FUNCTION.match(word) or words[1:2] == ["()"]:
                self.function = True
                words = words[1:] if word == "function" or words[1:2] == ["()"] else words
            else:
                return
            words = words[1:]

    def tiers(self, parts):
        """The STATES index of each simple command of one line, None for one that runs nothing."""
        out, reach = [], 0
        for index, (text, operator) in enumerate(parts):
            before, joined = parts[index - 1] if index else ("", "")
            self.keywords(text)
            words = _command_words(text)
            command = words[0] if words else ""
            # A command after `||`, after a condition's `&&` or after one that may not run may not run either.
            if joined == "||" or (joined == "&&" and (reach or (_command_words(before) or [""])[0] in CONDITIONS
                                                     or before.strip().startswith(("!", "((")))):
                reach = 2
            elif joined != "&&":
                reach = 0
            reach = max(reach, 2 if self.conditional() else 0)
            if command in PRINTS or ((not words and ASSIGNMENT.search(text)) or command in DECLARES) and not SUBSTITUTION.search(text):
                out.append(None)
                continue
            # A substitution in an assignment runs; `export`/`local`/... return their own status, not its.
            tier = max(reach, 1 if command in DECLARES else 0)
            follow = index
            while follow + 1 < len(parts) and parts[follow][1] in ("&&", "||", "|"):
                if parts[follow][1] == "||":
                    tier = max(tier, _fallback(parts[follow + 1][0]))
                    break
                follow += 1
            if command in ("exit", "return") and (reach or self.conditional()):
                # A failing conditional exit ends a passing run nowhere; any other may skip what follows.
                code = words[1] if len(words) > 1 else None
                failing = (code is None and joined == "||") or (code is not None and code.isdigit() and int(code) != 0)
                self.exited = self.exited or not failing
            elif command == "exit":
                self.exited = True
            out.append(tier)
        return out


def execution(step, shell=None):
    """(line, texts) for each command line of a run step; texts[i] is what the shell runs of the line at STATES[i]
    or surer, so the last is everything it may run. See the module docstring.

    Lines ending in a backslash, `&&`, `||` or `|` are joined with the next. The line that opens a here-document
    is kept, its body is not. A `shell:` other than bash or sh is not read: each line is only possibly run.
    """
    if (shell or "bash").strip() not in SHELLS:
        return [(line, ("", "", line)) for line in step]
    out, pending, terminator, state = [], "", None, _Shell()
    for line in step:
        if terminator:
            terminator = None if line == terminator else terminator
            continue
        if line.endswith("\\"):
            pending += line[:-1]
            continue
        parts = _simple_commands(pending + line)
        if len(parts) > 1 and not parts[-1][0].strip() and parts[-2][1] in ("&&", "||", "|"):
            pending += line + " "
            continue
        line, pending = pending + line, ""
        parts = [(_without_here_strings(text), operator) for text, operator in parts]
        texts = []
        tiers = state.tiers(parts)
        for level in range(len(STATES)):
            kept = [part for part, tier in zip(parts, tiers) if tier is not None and tier <= level]
            texts.append(("".join(text + operator for text, operator in kept[:-1]) + (kept[-1][0] if kept else "")).strip())
        out.append((line, tuple(texts)))
        terminator = _here_document(line)
    return out


def executed(step):
    """(line, what the shell may run of it) for each command line of a run step: execution's widest reading."""
    return [(line, texts[-1]) for line, texts in execution(step)]
