import {describe, expect, test} from 'bun:test';
import {runCli} from '../../helpers/runCli';

// Kinsta answers a failed operation with HTTP 200 and status 500 in the body.
const FAILED = {
    status: 500,
    message: 'Operation failed! Please refer to `data` for more details.',
    support_reference_id: 42,
    data: {
        status: 500,
        message: 'Quick setup cannot verify this domain',
        data: null,
    },
};

describe('operations get', () => {
    test('200 is completed', async () => {
        const r = await runCli(['operations', 'get', 'op1', '--json'], {
            routes: {'GET /operations/op1': {status: 200}},
        });
        expect(r.code).toBe(0);
        expect(JSON.parse(r.stdout)).toEqual({
            operation_id: 'op1',
            status: 'completed',
        });
    });

    test('202 is pending', async () => {
        const r = await runCli(['operations', 'get', 'op1', '--json'], {
            routes: {'GET /operations/op1': {status: 202}},
        });
        expect(r.code).toBe(0);
        expect(JSON.parse(r.stdout).status).toBe('pending');
    });

    test('500 is failed with exit 3 and the Kinsta message', async () => {
        const r = await runCli(['operations', 'get', 'op1'], {
            routes: {
                'GET /operations/op1': {
                    status: 500,
                    body: {message: 'Cache clear failed'},
                },
            },
        });
        expect(r.code).toBe(3);
        expect(r.stderr).toContain('Cache clear failed');
    });

    test('a 200 with status 500 in the body is failed, with the message from data', async () => {
        const r = await runCli(['operations', 'get', 'op1', '--json'], {
            routes: {'GET /operations/op1': {status: 200, body: FAILED}},
        });
        expect(r.code).toBe(3);
        const {error} = JSON.parse(r.stderr);
        expect(error.code).toBe('OPERATION_FAILED');
        expect(error.message).toBe('Quick setup cannot verify this domain');
        expect(error.hints).toEqual([
            'Operation: op1',
            'Kinsta support reference: 42',
        ]);
    });

    test('completed output carries data', async () => {
        const r = await runCli(['operations', 'get', 'op1', '--json'], {
            routes: {
                'GET /operations/op1': {
                    status: 200,
                    body: {status: 200, message: 'Done', data: {out: 'x'}},
                },
            },
        });
        expect(r.code).toBe(0);
        expect(JSON.parse(r.stdout)).toEqual({
            operation_id: 'op1',
            status: 'completed',
            message: 'Done',
            data: {out: 'x'},
        });
    });

    test('404 is a usage error', async () => {
        const r = await runCli(['operations', 'get', 'nope', '--json'], {
            routes: {'GET /operations/nope': {status: 404, body: {}}},
        });
        expect(r.code).toBe(2);
        const err = JSON.parse(r.stderr).error;
        expect(err.code).toBe('USAGE');
        expect(err.message).toContain('operation not found');
    });
});

describe('operations wait', () => {
    test('polls until completed', async () => {
        const r = await runCli(['operations', 'wait', 'op1', '--json'], {
            routes: {'GET /operations/op1': [{status: 202}, {status: 200}]},
        });
        expect(r.code).toBe(0);
        expect(JSON.parse(r.stdout)).toEqual({
            operation_id: 'op1',
            status: 'completed',
        });
    });

    test('a 200 with status 500 in the body exits 3 with the message from data', async () => {
        const r = await runCli(['operations', 'wait', 'op1', '--json'], {
            routes: {'GET /operations/op1': {status: 200, body: FAILED}},
        });
        expect(r.code).toBe(3);
        expect(r.stdout).toBe('');
        expect(JSON.parse(r.stderr).error.message).toBe(
            'Quick setup cannot verify this domain',
        );
    });

    test('a failed operation exits 3', async () => {
        const r = await runCli(['operations', 'wait', 'op1', '--json'], {
            routes: {
                'GET /operations/op1': {status: 500, body: {message: 'boom'}},
            },
        });
        expect(r.code).toBe(3);
    });

    test('losing contact while waiting exits 4 as an unknown outcome', async () => {
        // No route: the fake fetch rejects on every poll.
        const r = await runCli(['operations', 'wait', 'op1', '--json'], {
            routes: {},
        });
        expect(r.code).toBe(4);
        const {error} = JSON.parse(r.stderr);
        expect(error.code).toBe('OPERATION_TIMEOUT');
        expect(error.message).toContain('Lost contact with Kinsta');
        expect(error.hints).toContain(
            'Check with: kinstactl operations get op1',
        );
    });

    test('rejects a non-positive --timeout', async () => {
        const r = await runCli(
            ['operations', 'wait', 'op1', '--timeout', '0', '--json'],
            {routes: {}},
        );
        expect(r.code).toBe(2);
    });
});
