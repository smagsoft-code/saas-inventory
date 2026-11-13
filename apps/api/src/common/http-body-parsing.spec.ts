import 'reflect-metadata';
import fastifyMultipart from '@fastify/multipart';
import { BadRequestException, Body, Controller, Post, Req, ValidationPipe } from '@nestjs/common';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { IsNotEmpty, IsOptional, IsString } from 'class-validator';
import type { FastifyRequest } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HttpExceptionFilter } from './filters/http-exception.filter';
import { registerLenientJsonBody } from './http/lenient-json-body';

/**
 * GAP-F19-EMPTY-BODY — the request-body layer, exercised in-process with NO database and no service:
 * the real `registerLenientJsonBody` parser, the real global `ValidationPipe` options (copied from
 * `buildApp`) and the real `HttpExceptionFilter`, in front of four stand-in controllers that stand for
 * the four contract classes the API has (83 mutating handlers: 57 take a `@Body()` DTO, 26 take none,
 * 4 read a multipart upload). The behavioural proof against the real routes and PostgreSQL is
 * `test/http/http-input-validation.integration.test.ts`; this file adds the cases that suite does not
 * enumerate (whitespace, arrays / scalars, optional DTOs, multipart with the wrong content type).
 */
class RequiredDto {
  @IsString() @IsNotEmpty() name!: string;
}
class OptionalDto {
  @IsOptional() @IsString() note?: string;
}

let sideEffects = 0;

@Controller('stub')
class StubController {
  @Post('required') required(@Body() dto: RequiredDto) {
    sideEffects += 1;
    return { name: dto.name };
  }

  @Post('optional') optional(@Body() dto: OptionalDto) {
    sideEffects += 1;
    return { note: dto.note ?? null };
  }

  @Post('action') action() {
    sideEffects += 1;
    return { ok: true };
  }

  @Post('upload') async upload(@Req() request: FastifyRequest) {
    for await (const part of request.parts()) {
      if (part.type === 'file' && part.fieldname === 'file') return { size: (await part.toBuffer()).length };
    }
    throw new BadRequestException('No file was uploaded (expected a multipart "file" field).');
  }
}

// Vitest transforms with esbuild, which does not emit `design:paramtypes` (the production build and the integration suite use tsc/SWC,
// which do). Without it the ValidationPipe sees no DTO class and validates nothing, so the metadata TypeScript would emit is declared here.
Reflect.defineMetadata('design:paramtypes', [RequiredDto], StubController.prototype, 'required');
Reflect.defineMetadata('design:paramtypes', [OptionalDto], StubController.prototype, 'optional');

const JSON_CT = { 'content-type': 'application/json' };

describe('request body handling (GAP-F19-EMPTY-BODY)', () => {
  let app: NestFastifyApplication;

  beforeAll(async () => {
    const adapter = new FastifyAdapter();
    const moduleRef = await Test.createTestingModule({ controllers: [StubController] }).compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(adapter);
    await app.register(fastifyMultipart, { limits: { fileSize: 1024, files: 1 } });
    registerLenientJsonBody(adapter);
    app.useGlobalFilters(new HttpExceptionFilter());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterAll(async () => {
    await app.close();
  });

  const post = (url: string, headers: Record<string, string>, body?: string) =>
    app.inject({ method: 'POST', url, headers, ...(body === undefined ? {} : { body }) });
  const envelope = (res: { body: string }) => JSON.parse(res.body) as { statusCode: number; code: string; message: string };

  describe('endpoint that REQUIRES a body (DTO with mandatory fields)', () => {
    const cases: Array<[string, Record<string, string>, string | undefined, number]> = [
      ['no body, no content type', {}, undefined, 400],
      ['no body, JSON content type', JSON_CT, undefined, 400],
      ['empty string body, JSON content type', JSON_CT, '', 400],
      ['whitespace-only body, JSON content type', JSON_CT, '  \n\t ', 400],
      ['{}', JSON_CT, '{}', 400],
      ['null', JSON_CT, 'null', 400],
      ['[]', JSON_CT, '[]', 400],
      ['a JSON string', JSON_CT, '"abc"', 400],
      ['a JSON number', JSON_CT, '123', 400],
      ['wrong field type', JSON_CT, '{"name":123}', 400],
      ['unknown extra field (forbidNonWhitelisted)', JSON_CT, '{"name":"x","admin":true}', 400],
      ['malformed JSON', JSON_CT, '{"name": "x",', 400],
      ['text/plain body', { 'content-type': 'text/plain' }, 'abc', 400],
      ['unsupported media type', { 'content-type': 'application/xml' }, '<a/>', 415],
    ];
    it.each(cases)('%s -> %i, never a 500, no side effect', async (_label, headers, body, expected) => {
      const before = sideEffects;
      const res = await post('/stub/required', headers, body);
      expect(res.statusCode, res.body).toBe(expected);
      expect(sideEffects, 'the handler must not have run').toBe(before);
      const e = envelope(res);
      expect(e.statusCode).toBe(expected);
      expect(res.body).not.toMatch(/FST_ERR|FastifyError|at \S+\.(ts|js)|SyntaxError/);
    });

    it('a valid body is still accepted', async () => {
      const res = await post('/stub/required', JSON_CT, '{"name":"ok"}');
      expect(res.statusCode, res.body).toBe(201);
      expect(JSON.parse(res.body)).toEqual({ name: 'ok' });
    });
  });

  describe('endpoint with an OPTIONAL DTO (every property optional)', () => {
    it.each([
      ['no body, no content type', {}, undefined],
      ['no body, JSON content type', JSON_CT, undefined],
      ['whitespace-only body', JSON_CT, '   '],
      ['{}', JSON_CT, '{}'],
      ['null', JSON_CT, 'null'],
    ] as Array<[string, Record<string, string>, string | undefined]>)('%s is accepted (the contract allows it)', async (_l, headers, body) => {
      const res = await post('/stub/optional', headers, body);
      expect(res.statusCode, res.body).toBe(201);
      expect(JSON.parse(res.body)).toEqual({ note: null });
    });

    it('a provided optional property is read', async () => {
      const res = await post('/stub/optional', JSON_CT, '{"note":"hi"}');
      expect(JSON.parse(res.body)).toEqual({ note: 'hi' });
    });

    it.each([
      ['malformed JSON', '{"note":'],
      ['unknown property', '{"other":1}'],
      ['wrong type', '{"note":5}'],
    ])('%s is a 400', async (_l, body) => {
      const res = await post('/stub/optional', JSON_CT, body);
      expect(res.statusCode, res.body).toBe(400);
    });
  });

  describe('bodyless ACTION (confirm / cancel / approve / suspend — no @Body at all)', () => {
    it.each([
      ['no body, no content type', {}, undefined],
      ['no body, JSON content type', JSON_CT, undefined],
      ['empty string, JSON content type', JSON_CT, ''],
      ['whitespace-only, JSON content type', JSON_CT, ' \n '],
    ] as Array<[string, Record<string, string>, string | undefined]>)('%s runs the action', async (_l, headers, body) => {
      const res = await post('/stub/action', headers, body);
      expect(res.statusCode, res.body).toBe(201);
    });

    it('a body sent to an action that ignores it is ignored (not an error)', async () => {
      const res = await post('/stub/action', JSON_CT, '{"anything":true}');
      expect(res.statusCode, res.body).toBe(201);
    });

    it('malformed JSON is NOT an empty body: 400 and the action does not run', async () => {
      const before = sideEffects;
      const res = await post('/stub/action', JSON_CT, '{"a":');
      expect(res.statusCode, res.body).toBe(400);
      expect(sideEffects).toBe(before);
    });

    it('an unsupported media type is a 415 and the action does not run', async () => {
      const before = sideEffects;
      const res = await post('/stub/action', { 'content-type': 'application/xml' }, '<a/>');
      expect(res.statusCode, res.body).toBe(415);
      expect(sideEffects).toBe(before);
    });
  });

  describe('multipart upload handler (reads request.parts())', () => {
    it.each([
      ['no body, no content type', {}, undefined],
      ['no body, JSON content type', JSON_CT, undefined],
      ['a JSON body', JSON_CT, '{"file":"x"}'],
    ] as Array<[string, Record<string, string>, string | undefined]>)('%s is a controlled 4xx, never a 500', async (_l, headers, body) => {
      const res = await post('/stub/upload', headers, body);
      expect(res.statusCode, res.body).toBeGreaterThanOrEqual(400);
      expect(res.statusCode, res.body).toBeLessThan(500);
      expect(res.body).not.toMatch(/FST_|FastifyError|at \S+\.(ts|js)/);
    });

    it('a well-formed multipart request without the expected file field is a 400', async () => {
      const boundary = 'b0undary';
      const body = `--${boundary}\r\nContent-Disposition: form-data; name="note"\r\n\r\nhello\r\n--${boundary}--\r\n`;
      const res = await post('/stub/upload', { 'content-type': `multipart/form-data; boundary=${boundary}` }, body);
      expect(res.statusCode, res.body).toBe(400);
    });

    it('a well-formed multipart request with the file is accepted', async () => {
      const boundary = 'b0undary';
      const body = `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.txt"\r\nContent-Type: text/plain\r\n\r\nabc\r\n--${boundary}--\r\n`;
      const res = await post('/stub/upload', { 'content-type': `multipart/form-data; boundary=${boundary}` }, body);
      expect(res.statusCode, res.body).toBe(201);
      expect(JSON.parse(res.body)).toEqual({ size: 3 });
    });
  });
});
