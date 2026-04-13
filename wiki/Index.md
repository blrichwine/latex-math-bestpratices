# LaTeX Math Accessibility Best Practices

Best practices for writing LaTeX math expressions that are spoken clearly by screen readers using MathCAT and MathJax SRE.

## Topics

- [[Physical Units Encoding]]
- [[Fractions]]
- [[Superscripts and Subscripts]]
- [[Greek Letters]]
- [[Operators and Relations]]
- [[Matrices and Arrays]]
- [[Calculus and Integrals]]
- [[Set Theory]]
- [[Trigonometry]]
- [[Chemical Formulas]]

## How to use the speech tool

```bash
cd speech-tool
node --loader ts-node/esm src/index.ts '\frac{1}{2}'
node --loader ts-node/esm src/index.ts --json 'E = mc^2'
```
