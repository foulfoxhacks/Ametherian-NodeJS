export declare function createBuildGraph(tasks:Array<{id:string;dependsOn?:string[];run:Function}>):{plan():string[];run(context?:unknown):Promise<Record<string,unknown>>};
