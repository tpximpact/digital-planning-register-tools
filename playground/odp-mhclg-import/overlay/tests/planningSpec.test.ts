import * as fs from 'fs';
import * as path from 'path';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import {describe, expect, test} from 'vitest';
import submissionSchema from '../schemas/planningApplication.json';
import dataSchema from '../schemas/planningApplicationDataSpecification.json';

/**
 * Tests generated from the complete application examples published with the
 * MHCLG specification. See "MHCLG planning application schemas" in README.md
 */
const schemas = {
  planningApplication: submissionSchema,
  planningApplicationDataSpecification: dataSchema,
};

/** An entry in planningSpec.manifest.json, written by scripts/import-planning-spec.ts */
interface Example {
  file: string;
  schema: keyof typeof schemas;
  valid: boolean;
}

const manifest: {examples: Example[]} = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'planningSpec.manifest.json'), 'utf8'),
);

describe('MHCLG specification examples', () => {
  test('includes complete applications for both schemas', () => {
    for (const schema of Object.keys(schemas)) {
      expect(manifest.examples.map(e => e.schema)).toContain(schema);
    }
  });

  // Each example is a complete application, checked against the root schema
  test.each(manifest.examples)('$file (valid: $valid)', example => {
    const payload = JSON.parse(
      fs.readFileSync(
        path.join(__dirname, '../examples', example.file),
        'utf8',
      ),
    );

    const accepted = addFormats(new Ajv({allowUnionTypes: true})).validate(
      schemas[example.schema],
      payload,
    );

    expect(accepted).toBe(example.valid);
  });
});
