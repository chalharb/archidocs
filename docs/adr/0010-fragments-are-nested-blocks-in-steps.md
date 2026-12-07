# Fragments are nested blocks in a Dynamic View's steps

A Dynamic View was a flat list of Steps. Real scenarios branch, repeat and run in parallel, and sequence charts have a standard notation for that: UML combined fragments.

**A `steps` entry is a Step or a Fragment, written as a nested block.** A Fragment is a map with the operator as its only key (`alt`, `par`, `loop`, `opt`, `break`, `critical`, `neg`, `strict`, `seq`, `ignore`, `consider`, `assert`: the full UML set). Its value holds Operands, each with an optional guard (`when`) and its own `steps`, which may hold more Fragments. We chose nesting over a flat list with `begin` and `end` markers because the structure cannot be unbalanced, the YAML indents the way the chart nests, and the schema can say what each operator takes.

**Operators take what they mean.** `alt`, `par`, `strict` and `seq` take a list of Operands; the others take one. The last Operand of an `alt` may be `else: true` in place of `when`, and no other may. The schema is strict (`strictObject`, one operator key per Fragment), so a Fragment with two operators, an unknown key, or an `else` anywhere else is an error, reported at the line it is on. Load checks each entry against the form it is written in, as it does for selectors, so the message names the form meant.

**Numbering and playback stay flat, in document order.** Every Step is numbered by its written position, top to bottom through all Fragments, whether or not it resolves, and the viewer plays them in that order. A resolved Step records its `path`, the Fragments and Operands it sits in, and the View lists its `fragments` outer first with every Operand as written and each Operand's range of Step numbers, none for an Operand with no resolved Step. A Fragment with no resolved Step is left out, like a Step that doesn't resolve. Ranges over the flat list keep the layout, the outline and the MCP output simple: there is one list of Steps, and Fragments are frames drawn around ranges of it.

**Nothing about Relationships changes.** A Fragment does not take a Relationship; each Step inside it must still follow one. Fragments do not change which Elements take part.
