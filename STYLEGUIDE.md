# Style guide
(original version: dktools/data/STYLEGUIDE.md)

- [Style guide](#style-guide)
  - [General Principles](#general-principles)
    - [Structuring code](#structuring-code)
  - [Formatting](#formatting)
  - [Naming Conventions](#naming-conventions)
  - [Quotes](#quotes)
  - [Data Structures Formatting](#data-structures-formatting)
    - [List of values](#list-of-values)
    - [List of objects/dicsts](#list-of-objectsdicsts)
    - [Dict of lists](#dict-of-lists)
    - [Dict of dicts](#dict-of-dicts)
- [TypeScript/JavaScript/Svelte Specific Guidelines](#typescriptjavascriptsvelte-specific-guidelines)
  - [Semicolon Usage](#semicolon-usage)
  - [Imports](#imports)
  - [$props](#props)
    - [repeated patterns](#repeated-patterns)
      - [Prefer condenced code when there are repetitions](#prefer-condenced-code-when-there-are-repetitions)
    - [html void (self-closing) elements](#html-void-self-closing-elements)
- [SVG Specific Guidelines](#svg-specific-guidelines)
  - [inline svg](#inline-svg)
- [Python Specific Guidelines](#python-specific-guidelines)
  - [Comments and Documentation](#comments-and-documentation)

This style guide outlines the conventions and best practices for writing code in this project. Adhering to these guidelines will help maintain consistency, readability, and quality across the codebase.

This package uses

- [ ] python
- [ ] svelte
- [x] typescript
- [x] javascript
- [ ] html
- [ ] css
- [ ] scss
- [ ] less

Use the relevant MCP servers and/or LSP servers when available.

## General Principles

- Write clear and descriptive comments.
- Use meaningful variable and function names (use i,j,k only for loop indices).
- Keep functions and methods short and focused on a single task.
- Avoid deep nesting of code blocks.
- Use docstrings (python) or JSDoc (JavaScript/TypeScript) for documenting functions, classes, and modules.
- Follow language-specific best practices and conventions, except where overridden by this style guide.

### Structuring code

- functions and other code blocks should be less than 50 lines if possible, and ideally less than 30 lines. If a function exceeds this length, consider refactoring it into smaller functions or methods.
- files should generally be less than 300-400 lines long, and almost never more than 700 lines long. If a file exceeds this length, consider splitting it into multiple files or modules.
- each statement in a function should have the same level of abstraction. If a function contains statements at different levels of abstraction, consider refactoring it into multiple functions or methods.
- group related functions and classes together in the same file or module, and use clear and descriptive names for files and modules to indicate their purpose and contents.

## Formatting

- Use 4 spaces for indentation (no tabs).
- Limit lines to a maximum of 79 characters (preferably, up to 100 if needed). HTML can use longer lines if it improves readability.
- use blank lines to separate thoughts inside functions (e.g., between logical blocks of code).
- Prefer single quotes for strings unless the string contains a single quote character.
- Place imports at the top of the file, grouped by standard library, third-party, and local imports.

## Naming Conventions
Follow these naming conventions even in languages that normally use different conventions:

- Use `snake_case` for variable and function names.
- Use `PascalCase` for class names.
- Use `UPPER_SNAKE_CASE` for constants.
- Use kebab-case for file, directory, and url names.
- use required casing where dictated by frameworks or libraries (e.g., React components, Svelte components, etc.).
  (e.g. use toString() in JavaScript, not to_string())

## Quotes

Use single quotes for strings unless the string contains a single quote character.
Don't change existing quotes.

## Data Structures Formatting
### List of values
Lists of values should be formatted like this:

    variable = [
        value1,
        value2,
        value3,
    ]

except for short lists that fit on one line:

    variable = [value1, value2, value3]

### List of objects/dicsts

Lists of objects should be formatted like this:

    variable = [{
        property: value,
        property2: value2,
    }, {
        property: value,
        property2: value2,
    }]

### Dict of lists

Dicts of lists should be formatted like this:

    variable = {
        key1: [value1, value2],
        key2: [value1, value2],
    }

### Dict of dicts

Dicts of dicts should be formatted like this:

    variable = {
        key1: {
            property: value,
            property2: value2,
        },
        key2: {
            property: value,
            property2: value2,
        },
    }

# TypeScript/JavaScript/Svelte Specific Guidelines

## Semicolon Usage
- Omit semicolons at the end of statements, except where necessary to avoid ambiguity.
- Do not add semicolons to existing code that omits them.
- Do use semicolons for return statements.

    // Correct
    const value = 42

    function getValue() {
        return value
    }

    // Incorrect
    const value = 42;

    function getValue() {
        return value;
    }

## Imports

Imports should be grouped by standard library, third-party, and local imports and use single quotes. Formatting should be

    import { ClientSyllabus, ClientCustomer } from '@norsktest/models/client-models'

use multiple lines if the import statement is too long:

    import { 
        ClientSyllabus,
        ClientCustomer,
    } from '@norsktest/models/client-models'

## $props

    const { data } = $props();

or if multiple values:

    const { 
        data, 
        user 
    } = $props();
