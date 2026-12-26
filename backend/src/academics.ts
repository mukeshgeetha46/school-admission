import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { approvedInstitution } from './auth.js';
import type { PrismaClient } from './generated/prisma/client.js';
import { HttpError, parse, uuid } from './http.js';

const label = z.string().trim().min(1).max(80);
const yearNumber = z.coerce.number().int().min(1).max(100);
const academicInput = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('CLASS'), name: label }).strict(),
  z.object({ kind: z.literal('SECTION'), name: label, parentId: uuid }).strict(),
  z.object({ kind: z.literal('DEPARTMENT'), name: label }).strict(),
  z.object({ kind: z.literal('COURSE'), name: label, parentId: uuid }).strict(),
  z.object({ kind: z.literal('YEAR'), number: yearNumber, parentId: uuid }).strict(),
  z.object({ kind: z.literal('SEMESTER'), number: yearNumber, parentId: uuid }).strict(),
]);

export function academicRoutes(db: PrismaClient, authenticate: RequestHandler) {
  const router = Router();
  router.get('/institutions/:id/targets', async (request, response) => {
    const id = parse(uuid, request.params.id);
    const institution = await db.institution.findFirst({
      where: { id, status: 'APPROVED' },
      select: {
        name: true,
        type: true,
        classes: { select: { id: true, name: true }, orderBy: { name: 'asc' } },
        departments: {
          select: { name: true, courses: { select: { id: true, name: true }, orderBy: { name: 'asc' } } },
          orderBy: { name: 'asc' },
        },
      },
    });
    if (!institution) throw new HttpError(404, 'Institution not found.');
    const items = institution.type === 'SCHOOL' ? institution.classes : institution.departments.flatMap(
      (department) => department.courses.map((course) => ({ id: course.id, name: `${department.name} / ${course.name}` })),
    );
    response.json({ institution: { id, name: institution.name, type: institution.type }, items });
  });

  router.use('/institution/academics', authenticate, (_request, response, next) => {
    approvedInstitution(response);
    next();
  });

  router.get('/institution/academics', async (_request, response) => {
    const { institution } = approvedInstitution(response);
    const institutionId = institution.id;
    if (institution.type === 'SCHOOL') {
      const classes = await db.schoolClass.findMany({
        where: { institutionId }, orderBy: { name: 'asc' },
        include: { sections: { orderBy: { name: 'asc' } } },
      });
      response.json({ classes, departments: [] });
    } else {
      const departments = await db.collegeDepartment.findMany({
        where: { institutionId }, orderBy: { name: 'asc' },
        include: { courses: { orderBy: { name: 'asc' }, include: {
          years: { orderBy: { number: 'asc' }, include: { semesters: { orderBy: { number: 'asc' } } } },
        } } },
      });
      response.json({ classes: [], departments });
    }
  });

  router.post('/institution/academics', async (request, response) => {
    const { institution } = approvedInstitution(response);
    const data = parse(academicInput, request.body);
    const institutionId = institution.id;
    if ((institution.type === 'SCHOOL') !== ['CLASS', 'SECTION'].includes(data.kind)) {
      throw new HttpError(400, 'Academic level does not match the institution type.');
    }
    switch (data.kind) {
      case 'CLASS':
        response.status(201).json(await db.schoolClass.create({ data: { institutionId, name: data.name } }));
        break;
      case 'SECTION':
        response.status(201).json(await db.schoolSection.create({ data: { institutionId, name: data.name, classId: data.parentId } }));
        break;
      case 'DEPARTMENT':
        response.status(201).json(await db.collegeDepartment.create({ data: { institutionId, name: data.name } }));
        break;
      case 'COURSE':
        response.status(201).json(await db.collegeCourse.create({ data: { institutionId, name: data.name, departmentId: data.parentId } }));
        break;
      case 'YEAR':
        response.status(201).json(await db.collegeYear.create({ data: { institutionId, number: data.number, courseId: data.parentId } }));
        break;
      case 'SEMESTER':
        response.status(201).json(await db.collegeSemester.create({ data: { institutionId, number: data.number, yearId: data.parentId } }));
        break;
    }
  });

  router.patch('/institution/academics/:id', async (request, response) => {
    const { institution } = approvedInstitution(response);
    const id = parse(uuid, request.params.id);
    const where = { institutionId_id: { institutionId: institution.id, id } };
    const patch = parse(z.discriminatedUnion('kind', [
      z.object({ kind: z.enum(['CLASS', 'SECTION', 'DEPARTMENT', 'COURSE']), name: label }).strict(),
      z.object({ kind: z.enum(['YEAR', 'SEMESTER']), number: yearNumber }).strict(),
    ]), request.body);
    if ('name' in patch) {
      const models = { CLASS: db.schoolClass, SECTION: db.schoolSection, DEPARTMENT: db.collegeDepartment, COURSE: db.collegeCourse };
      switch (patch.kind) {
        case 'CLASS': await models.CLASS.update({ where, data: { name: patch.name } }); break;
        case 'SECTION': await models.SECTION.update({ where, data: { name: patch.name } }); break;
        case 'DEPARTMENT': await models.DEPARTMENT.update({ where, data: { name: patch.name } }); break;
        case 'COURSE': await models.COURSE.update({ where, data: { name: patch.name } }); break;
      }
    } else if (patch.kind === 'YEAR') {
      await db.collegeYear.update({ where, data: { number: patch.number } });
    } else {
      await db.collegeSemester.update({ where, data: { number: patch.number } });
    }
    response.status(204).end();
  });
  return router;
}
