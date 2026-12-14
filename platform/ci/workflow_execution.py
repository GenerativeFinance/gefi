"""What a workflow step really executes on a pull request (#968 scope 1, used by workflow_parity.py).

The parity matrix lets a duplicated command leave a workflow once the canonical lanes cover it, so "this command
still runs on pull requests" must mean that it executes there, not that its text is still in the file. Two readings
of the text decide that:

- `on_pull_request(condition)` evaluates an `if:` expression for a passing `pull_request` run with three values:
  True (holds), False (cannot hold) and None (the event does not decide it: matrix filters, inputs, step outputs).
  A pull request fixes `github.event_name` to `pull_request`, `github.ref_type` to `branch` and `github.ref` to
  `refs/pull/<n>/merge`; `always()` and `success()` hold, `failure()` and `cancelled()` do not. `==`, `!=`, `!`,
  `&&`, `||`, parentheses, `startsWith`, `contains` and `fromJSON` are read. Anything else that reads the event or
  the ref (or cannot be parsed while naming them) is False: the checker then reports the step as not running on
  pull requests instead of guessing that it does.
- `executed(step)` gives each command line of a `run:` step next to what the shell runs of it. Comments,
  here-document bodies and the arguments of `echo`, `printf`, `:` and `true` are text, so a classified command
  found only there is printed, not run.

Both read text only. A command that runs but cannot fail (`|| true`, `continue-on-error`), that sits behind
shell control flow (`if false; then ...`), or whose text is handed to another program (`/bin/echo`, a here-string,
an assignment) still counts as run; only observed results can settle those.

Stdlib only, so it runs in every lane.
"""
import json
import re

# What a pull_request event fixes: (leading text that is known, whether that is the whole value).
FIXED = {"github.event_name": ("pull_request", True), "github.ref_type": ("branch", True),
         "github.ref": ("refs/pull/", False), "github.ref_name": ("", False)}
STATUS = {"always": True, "success": True, "failure": False, "cancelled": False}
TOKEN = re.compile(r"\s*(?:'((?:[^']|'')*)'|(&&|\|\||[=!<>]=|[!<>(),])|([^\s'!=<>&|(),]+))")
READS_EVENT = re.compile(r"event_name|github\.ref|github\s*\[", re.I)
PRINTS = {"echo", "printf", ":", "true"}
# Shell words and VAR=value assignments that may stand before the command a simple command runs. The three value
# alternatives share no first character, so a line of many quote pairs is read in linear time, not exponential. An
# unterminated quote is not an assignment, so its line counts as running a command.
BEFORE_COMMAND = re.compile(r"""^(?:(?:(?:if|then|else|elif|do|while|until|time|exec|command|!|\{|\()|\w+=(?:"[^"]*"|'[^']*'|[^\s"'])*)\s+)*""")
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


def executed(step):
    """(line, what the shell runs of it) for each command line of a run step; see the module docstring.

    Lines ending in a backslash are joined first. The line that opens a here-document is kept, its body is not.
    """
    out, pending, terminator = [], "", None
    for line in step:
        if terminator:
            terminator = None if line == terminator else terminator
            continue
        if line.endswith("\\"):
            pending += line[:-1]
            continue
        line, pending = pending + line, ""
        kept = [(text, operator) for text, operator in _simple_commands(line)
                if (BEFORE_COMMAND.sub("", text.strip()).split(None, 1) or [""])[0] not in PRINTS]
        ran = "".join(text + operator for text, operator in kept[:-1]) + (kept[-1][0] if kept else "")
        out.append((line, ran.strip()))
        terminator = _here_document(line)
    return out
